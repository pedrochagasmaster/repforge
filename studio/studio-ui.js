/* Trainer site screens (Plan 086 slices 5 and 6): first run, Clients, a client, adding one, starting loads, the
 * handoff, Programs, Backup and Open a link (slice 5); a client's review, all sessions, adjusting the program and
 * sending the update, and the landing for a sessions link opened in a browser with no client list (slice 6), as
 * approved in docs/design/trainer-site (owner, 2026-11-29).
 *
 * One page, drawn from state. The same content is a pushed page on a phone and the main pane beside the rail and
 * the list from 1024 wide, so each screen is built once. Every word comes from studio-strings.js (approved for the
 * site) or the app's i18n.js (shared strings, unchanged).
 *
 * Rules this module keeps:
 *   - every write goes through the service, so the screen shows only what the device committed;
 *   - a `stale` refusal (another tab or an import wrote first) stops this tab with "Reload"; another tab's write is
 *     announced on a BroadcastChannel that carries no data;
 *   - a relay link is held in memory for this tab only, never stored; nothing is logged and nothing is sent but
 *     through the relay client.
 */
(function trainerSiteUi(root) {
  "use strict";

  const PREFS_KEY = "taurifer_studio_prefs_v1";
  const CHANNEL = "taurifer-studio";
  const WIDE = "(min-width: 1024px)";
  /** Which counts in a sentence take a singular noun when they are 1 (`studio.count.<noun>.one` in place of `.other`). */
  const COUNTED_NOUNS = Object.freeze({
    "studio.program.meta": { d: "day_per_week", w: "week" },
    "studio.backup.last": { n: "client", p: "program" },
    "studio.backup.import_body": { n: "client", p: "program", m: "client", q: "program" },
    "studio.backup.import_device_sessions": { m: "client", q: "program", s: "received_session" },
    "studio.client.loads_row.other": { m: "exercise" },
    "studio.sessions.row_sub": { e: "exercise", s: "set" },
  });
  // A page's heading, where focus goes when the control that had it is gone after a redraw.
  const PAGE_HEADINGS = "#entryHeading, .page-title, .ts-hero";
  // The notes a review shows before leading to All sessions.
  const NOTES_SHOWN = 5;
  // How the app names a load that is not a plain load (its shipped focus.metric strings).
  const LOAD_KIND_WORDS = Object.freeze({ loadPerSideKg: "focus.metric.load_per_side_kg", persistentLoadPerSideKg: "focus.metric.persistent_load_per_side_kg", assistanceKg: "focus.metric.assistance_kg" });
  const METRIC_WORDS = Object.freeze({ loadKg: "focus.metric.load_kg", assistanceKg: "focus.metric.assistance_kg", reps: "focus.metric.reps",
    durationSeconds: "focus.metric.duration_seconds", distanceShortMeters: "focus.metric.distance_short_meters", distanceLongMeters: "focus.metric.distance_long_meters",
    loadPerSideKg: "focus.metric.load_per_side_kg", repsPerSide: "focus.metric.reps_per_side", durationPerSideSeconds: "focus.metric.duration_per_side_seconds",
    persistentLoadPerSideKg: "focus.metric.persistent_load_per_side_kg", distanceShortPerSideMeters: "focus.metric.distance_short_per_side_meters" });
  const PROGRAM_FILE_KIND = "taurifer-program";
  const PROGRAM_FILE_VERSION = 4;
  const OLD_BACKUP_DAYS = 7;
  const DAY_MS = 86400000;
  const LOAD_RE = /^\d{1,4}(?:[.,]\d{1,3})?$/u;
  // A new program's settings: the app's own defaults for the settings a program carries (app.js DEFAULTS).
  const NEW_PROGRAM_SETTINGS = Object.freeze({ jumpPct: 2.5, minJump: 2.5, rirHigh: 2, hardRir: 4, restSec: 120, unit: "kg", rirMode: "effort" });
  const NEW_CLIENT = "__new__";
  const DEFAULT_DAY_NAME = /^Day\s+(\d+)$/u;
  // Relay and document failures as the app names them (app.js, relay gate): what the trainer can do differs, not the cause.
  const OPEN_FAILURES = Object.freeze({
    network: "unavailable", "service-unavailable": "unavailable", "service-error": "unavailable", "rate-limited": "unavailable",
    "invalid-response": "unavailable", exception: "unavailable", unavailable: "expired", "unsupported-version": "newer",
    "storage-full": "full",
  });

  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const first = (name) => String(name || "").trim().split(/\s+/u)[0] || "";

  /* ---------------------------------------------------------------- preferences */

  function readPrefs(storage) {
    try {
      const parsed = JSON.parse(storage.getItem(PREFS_KEY) || "null");
      return {
        lang: parsed?.lang === "pt" || parsed?.lang === "en" ? parsed.lang : null,
        theme: ["light", "dark", "system"].includes(parsed?.theme) ? parsed.theme : "system",
      };
    } catch {
      return { lang: null, theme: "system" };
    }
  }

  function writePrefs(storage, prefs) {
    try { storage.setItem(PREFS_KEY, JSON.stringify({ lang: prefs.lang, theme: prefs.theme })); } catch { /* a preference that cannot be kept lasts for this tab */ }
  }

  function applyTheme(doc, theme, matchMedia) {
    let dark = theme === "dark";
    if (theme === "system") { try { dark = matchMedia("(prefers-color-scheme: dark)").matches; } catch { dark = false; } }
    doc.documentElement.dataset.theme = dark ? "dark" : "light";
  }

  function detectLang(win) {
    try { return String(win.navigator.language || "").toLowerCase().startsWith("pt") ? "pt" : "en"; } catch { return "en"; }
  }

  /* ---------------------------------------------------------------- program facts */

  function trainingDays(definition) {
    return (definition?.days || []).filter((day) => day.kind === "training").sort((a, b) => a.order - b.order);
  }

  function slotsOf(day) {
    return [...(day.slots || [])].sort((a, b) => a.order - b.order);
  }

  /** "2 × 4–8": the first week's working sets and rep range of one slot. */
  function prescription(slot) {
    const cycle = (slot.prescriptionsByCycle || []).find((entry) => entry.cycleIndex === 1) || (slot.prescriptionsByCycle || [])[0];
    const sets = cycle?.sets || [];
    if (!sets.length) return "";
    const reps = sets.map((set) => set.targets?.reps || set.targets?.repsPerSide).find(Boolean);
    if (!reps) return String(sets.length);
    const range = reps.min === reps.max ? String(reps.min) : `${reps.min}–${reps.max}`;
    return `${sets.length} × ${range}`;
  }

  /* ---------------------------------------------------------------- the page */

  function mount({ document: doc, window: win, context }) {
    const { studio, setupOptions } = context;
    const Strings = win.TauriferStudioStrings;
    const Qr = win.RepForgeQrCode;
    const Contract = win.RepForgeTrainerRelayContract;
    const Backup = win.TauriferStudioBackup;
    const Model = win.TauriferStudioModel;
    const Transition = win.RepForgeProgramTransition;
    const ReviewData = win.TauriferStudioReview;
    const storage = (() => { try { return win.localStorage; } catch { return null; } })();
    const media = (query) => { try { return win.matchMedia(query); } catch { return { matches: false, addEventListener() {} }; } };
    const now = () => (typeof win.__studioNow === "function" ? new Date(win.__studioNow()) : new Date());
    const library = new Map((win.RepForgeExercises?.library || []).map((entry) => [entry.id, entry]));

    const prefs = storage ? readPrefs(storage) : { lang: null, theme: "system" };
    const S = {
      lang: prefs.lang || detectLang(win),
      theme: prefs.theme,
      tab: "clients",
      view: null,
      first: studio.isEmpty && !studio.storageWasCleared,
      // The data on this device was cleared: shown until a backup is imported or the trainer starts empty, also after
      // a sessions link was opened here meanwhile (studio.lostBefore survives a reload).
      lost: studio.lostBefore === true || (studio.isEmpty && studio.storageWasCleared),
      query: "",
      stale: false,
      dialog: null,
      links: new Map(),
      opener: null,
      seen: new Map(),
      safariHow: false,
      status: null,
      busy: false,
      updateNames: new Map(),
      fresh: new Set(),
      // Review data per client, read from the device and kept while the client's updates are unchanged.
      reviews: new Map(),
      openSession: null,
      // Clients whose adjustment kept the trainer's unsent changes as they were, because they could not be carried onto
      // what the client trains now: the editor and the update say so until the update is sent.
      clientChanged: new Set(),
    };
    const drafts = {};

    /* ------------------------------------------------------------ words */

    const t = (key, vars) => {
      const pt = S.lang === "pt";
      let text = (pt ? Strings.PT : Strings.EN)[key] ?? (pt ? Strings.REUSED_PT : Strings.REUSED_EN)?.[key]
        ?? (pt ? Strings.SHARED_PT : Strings.SHARED_EN)[key];
      if (text === undefined) throw new Error("no string " + key);
      if (vars) text = text.replace(/\{(\w+)\}/gu, (whole, name) => (vars[name] != null ? String(vars[name]) : whole));
      return text;
    };
    /** A sentence about counts (owner, 2026-11-29). With `n` of 1 or 0, the key's whole `.one` or `.none` form when
     *  one is approved; then each count named in COUNTED_NOUNS that is 1 gets the approved singular words in place of
     *  the plural ones, so "1 client, 3 programs" reads right with each count varying on its own. */
    const counted = (key, n, vars) => {
      const base = key.replace(/\.other$/u, "");
      const pt = S.lang === "pt";
      const known = (name) => ((pt ? Strings.PT : Strings.EN)[name] ?? (pt ? Strings.SHARED_PT : Strings.SHARED_EN)[name]) !== undefined;
      const form = n === 1 && known(base + ".one") ? base + ".one" : n === 0 && known(base + ".none") ? base + ".none" : key;
      let text = t(form);
      for (const [name, noun] of Object.entries(COUNTED_NOUNS[form] || {})) {
        if (vars[name] === 1 && known(`studio.count.${noun}.one`)) text = text.replace(t(`studio.count.${noun}.other`).replace("{count}", `{${name}}`), t(`studio.count.${noun}.one`));
      }
      return text.replace(/\{(\w+)\}/gu, (whole, name) => (vars[name] != null ? String(vars[name]) : whole));
    };
    /** Whether the owner approved this string (a string still waiting is never shown). */
    const approved = (key) => {
      const pt = S.lang === "pt";
      return ((pt ? Strings.PT : Strings.EN)[key] ?? (pt ? Strings.REUSED_PT : Strings.REUSED_EN)?.[key] ?? (pt ? Strings.SHARED_PT : Strings.SHARED_EN)[key]) !== undefined;
    };
    const locale = () => (S.lang === "pt" ? "pt-BR" : "en-US");
    const dateLong = (iso) => new Intl.DateTimeFormat(locale(), { month: "long", day: "numeric" }).format(new Date(iso));
    const dateShort = (iso) => new Intl.DateTimeFormat(locale(), { month: "short", day: "numeric" }).format(new Date(iso));
    const dayStart = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    /** A logged session's date ("2026-11-24") is a calendar day on the client's device: read it as a local day. */
    const calendarDay = (ymd) => {
      const match = /^(\d{4})-(\d{2})-(\d{2})/u.exec(String(ymd));
      return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : new Date(ymd);
    };
    const dayLong = (ymd) => new Intl.DateTimeFormat(locale(), { month: "long", day: "numeric" }).format(calendarDay(ymd));
    const sessionDate = (ymd) => new Intl.DateTimeFormat(locale(), { weekday: "short", month: "short", day: "numeric" }).format(calendarDay(ymd));
    const kg = (value) => new Intl.NumberFormat(locale(), { maximumFractionDigits: 2, useGrouping: false }).format(value);
    /** "today", "yesterday", "3 days ago" from the browser's own words; an older day as "on Nov 12". */
    const when = (iso) => {
      const days = Math.round((dayStart(now()) - dayStart(new Date(iso))) / DAY_MS);
      if (days >= 0 && days < 7) return new Intl.RelativeTimeFormat(locale(), { numeric: "auto" }).format(-days, "day");
      return t("studio.when.date", { date: dateShort(iso) });
    };
    const exerciseName = (program, exerciseId) => {
      const custom = (program?.customExercises || []).find((entry) => entry.id === exerciseId);
      if (custom?.name) return custom.name;
      const entry = library.get(exerciseId);
      if (!entry) return exerciseId;
      return S.lang === "pt" && entry.namePt ? entry.namePt : entry.name;
    };
    /** A day's name as the app shows it: a generated day in the trainer's language, "Day 1" as "Dia 1". */
    const dayName = (day, definition) => {
      const key = win.RepForgeProgramCompiler?.generatedDayNameKey?.(definition, day?.id);
      const table = S.lang === "pt" ? Strings.SHARED_PT : Strings.SHARED_EN;
      if (key && table[key]) return table[key];
      const match = DEFAULT_DAY_NAME.exec(String(day?.name || "").trim());
      return match ? t("program.default.day", { n: Number(match[1]) }) : String(day?.name || "");
    };
    let toastTimer = 0;
    const toast = (message) => {
      const node = doc.querySelector("#toast");
      if (!node) return;
      node.textContent = message;
      node.classList.remove("hidden");
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => node.classList.add("hidden"), 3200);
    };
    const programMeta = (program) => counted("studio.program.meta", null, { d: trainingDays(program.definition).length, w: program.definition.cycles });

    /* ------------------------------------------------------------ workspace reads */

    const ws = () => studio.workspace;
    const clients = () => Object.values(ws()?.clients || {}).filter((client) => !client.archivedAt)
      .sort((a, b) => a.name.localeCompare(b.name, locale()));
    const client = (id) => ws()?.clients?.[id] || null;
    const programOf = (c) => (c && c.currentProgramId ? ws().programs[c.currentProgramId] || null : null);
    const trainerPrograms = () => Object.values(ws()?.programs || {}).filter((program) => program.clientId === null)
      .sort((a, b) => a.name.localeCompare(b.name, locale()));
    const handoffsOf = (id) => Object.values(ws()?.handoffs || {}).filter((handoff) => handoff.clientId === id)
      .sort((a, b) => (a.sentAt < b.sentAt ? 1 : -1));
    const updatesOf = (id) => Object.values(ws()?.updates || {}).filter((update) => update.clientId === id)
      .sort((a, b) => (a.receivedAt < b.receivedAt ? 1 : -1));
    const unassigned = () => Object.values(ws()?.updates || {}).filter((update) => update.clientId === null)
      .sort((a, b) => (a.receivedAt < b.receivedAt ? 1 : -1));
    const updateSummary = (update, programName = null) => counted("studio.open.summary.other", update.sessionIds.length, { n: update.sessionIds.length,
      program: programName ?? programOf(client(update.clientId))?.name ?? S.updateNames.get(update.id) ?? "",
      from: dayLong(update.firstDate), to: dayLong(update.lastDate), date: dayLong(update.firstDate) });
    const sessionCount = (id) => new Set(updatesOf(id).flatMap((update) => update.sessionIds)).size;
    const usedBy = (programId) => clients().filter((c) => programOf(c)?.sourceProgramId === programId).length;

    /** What this device knows about a client, in one line (docs/design/trainer-site/README.md "What a status line may say"). */
    function statusLine(c) {
      const updates = updatesOf(c.id);
      const sent = liveUpdateLink(c);
      if (sent) return { text: t("studio.status.update_link", { when: when(sent.sentAt), date: dateShort(sent.expiresAt) }) };
      if (updates.length) {
        const n = sessionCount(c.id);
        return { text: t(n === 1 ? "studio.status.received.one" : "studio.status.received.other", { n, when: when(updates[0].receivedAt) }),
          fresh: S.fresh.has(updates[0].id) && S.seen.get(c.id) !== updates[0].id };
      }
      const handoff = handoffsOf(c.id)[0];
      if (handoff) {
        if (Date.parse(handoff.expiresAt) > now().getTime()) return { text: t("studio.status.handoff_link", { when: when(handoff.sentAt), date: dateShort(handoff.expiresAt) }) };
        return { text: t("studio.status.link_expired", { date: dateShort(handoff.expiresAt) }) };
      }
      return { text: t("studio.status.no_link") };
    }

    /** The update link created after the client's latest sessions, while it works: what this device last did for them. */
    function liveUpdateLink(c) {
      const handoff = handoffsOf(c.id)[0];
      const latest = updatesOf(c.id)[0];
      if (!handoff || !latest || handoff.sentAt <= latest.receivedAt || Model.handoffKind(ws(), handoff) !== "update") return null;
      return Date.parse(handoff.expiresAt) > now().getTime() ? handoff : null;
    }

    /* ------------------------------------------------------------ review data (slice 6) */

    const reviewKey = (id) => updatesOf(id).map((update) => `${update.id}:${update.rev}`).sort().join(",");
    const loadingReviews = new Map();
    /** The client's review from the device, or null while it is read (the page is drawn again when it arrives). */
    function reviewOf(id) {
      const key = reviewKey(id);
      const held = S.reviews.get(id);
      if (held?.key === key) return held;
      const pending = loadingReviews.get(id);
      if (!pending || pending.key !== key) {
        loadReview(id).then(() => {
          if (S.view?.id === id || S.view?.clientId === id || review?.clientId === id) render();
        });
      }
      return null;
    }
    async function loadReview(id) {
      const key = reviewKey(id);
      const pending = loadingReviews.get(id);
      if (pending?.key === key) return pending.promise;
      const promise = Promise.resolve().then(() => studio.reviewClient(id)).catch(() => ({ ok: false, code: "invalid-stored-data" }))
        .then((read) => {
          const value = { ...read, key };
          if (loadingReviews.get(id)?.promise === promise) {
            loadingReviews.delete(id);
            if (reviewKey(id) === key) S.reviews.set(id, value);
          }
          return value;
        });
      loadingReviews.set(id, { key, promise });
      return promise;
    }
    /** Where Adjust starts for this client (studio-model.js adjustStart): what they train now, the trainer's unsent
     *  changes carried onto it when they can be. */
    function startOf(c, data) {
      if (!data?.ok) return { kind: "copy" };
      return Model.adjustStart({ copy: programOf(c), trains: data.program, received: data.received || [], lastSentAt: handoffsOf(c.id)[0]?.sentAt ?? null }, setupOptions);
    }
    async function reconcileCopy(c, data) {
      const start = startOf(c, data);
      if (start.kind === "kept") S.clientChanged.add(c.id);
      if (!start.definition) return true;
      const copy = programOf(c);
      let saved;
      try {
        saved = await studio.saveProgram({ ...copy, name: start.name, definition: start.definition, customExercises: start.customExercises });
      } catch {
        saved = { ok: false, code: "storage-error" };
      }
      settle(saved);
      if (saved.ok) S.clientChanged.delete(c.id);
      else if (saved.code !== "stale" && saved.code !== "storage-full") toast(t("toast.program_save_failed"));
      return saved.ok;
    }

    /** Changes made here and not sent yet, compared with what the client trains now. */
    function unsentChanges(c, data) {
      const copy = programOf(c), last = handoffsOf(c.id)[0];
      if (!copy || !data?.ok || !data.program || liveUpdateLink(c) || (last && copy.updatedAt <= last.sentAt)) return 0;
      const start = startOf(c, data);
      if (start.kind === "received") return 0;
      return Model.updateChanges(data.program, start.definition ? { ...copy, ...start } : copy).length;
    }
    function changesFor(c, data) {
      return Model.updateChanges(data?.program, programOf(c));
    }
    function canSendUpdate(c, data) {
      return S.view.allowUnchanged || S.clientChanged.has(c.id) || changesFor(c, data).length > 0;
    }
    /** A day as the client logged it ("Day 2"), named as the app names it in the trainer's language. */
    function loggedDayName(name, definition) {
      const day = (definition?.days || []).find((entry) => entry.name === name);
      if (day) return dayName(day, definition);
      const match = DEFAULT_DAY_NAME.exec(String(name || "").trim());
      return match ? t("program.default.day", { n: Number(match[1]) }) : String(name || "");
    }
    /** The exercise a logged set is about, named in the trainer's language when the catalogue knows it. */
    function loggedName(set, program) {
      if (set.performedName && set.performedName !== set.name) return set.performedName;
      const slot = trainingDays(program?.definition).flatMap((day) => slotsOf(day)).find((entry) => entry.id === set.exerciseId);
      const id = slot ? slot.exerciseId : set.libraryId;
      return id && (library.has(id) || (program?.customExercises || []).some((entry) => entry.id === id)) ? exerciseName(program, id) : set.name;
    }
    const isWorking = (set) => set.warmup !== true && set.ramp !== true;

    /** The backup reminder: none, the first one, an old one (clients or sessions added since, and seven days passed), or the quiet line. */
    function backupPrompt() {
      const meta = ws()?.meta;
      if (!meta || !clients().length) return { kind: "none" };
      if (!meta.lastBackupAt) return { kind: "never" };
      const since = Date.parse(meta.lastBackupAt);
      const added = clients().some((c) => Date.parse(c.createdAt) > since)
        || Object.values(ws().updates).some((update) => Date.parse(update.receivedAt) > since);
      if (added && now().getTime() - since >= OLD_BACKUP_DAYS * DAY_MS) return { kind: "old", when: when(meta.lastBackupAt) };
      return { kind: "quiet", when: when(meta.lastBackupAt) };
    }

    /** iPhone and iPad, where Safari deletes a site's data after seven days of use without a visit unless it is on the Home Screen. */
    function onIos() {
      if (win.__studioPlatform) return win.__studioPlatform === "ios";
      const nav = win.navigator || {};
      return /iPhone|iPad|iPod/u.test(nav.userAgent || "") || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1);
    }
    const installed = () => {
      try { return media("(display-mode: standalone)").matches || win.navigator.standalone === true; } catch { return false; }
    };

    /* ------------------------------------------------------------ markup helpers */

    const icon = (name) => `<span class="icon-mask icon-mask--${name}" aria-hidden="true"></span>`;
    const chev = `<span class="chevron" aria-hidden="true"></span>`;
    const btn = (kind, label, action, attrs = "") => `<button type="button" class="btn btn--${kind}${kind === "cta" ? " btn--noarrow" : ""}" data-act="${action}" ${attrs}>${esc(label)}</button>`;
    const textLink = (label, action, extra = "", attrs = "") => `<button type="button" class="text-link ${extra}" data-act="${action}" ${attrs}>${esc(label)}</button>`;
    const caption = (text, extra = "") => `<p class="ts-caption ${extra}">${esc(text)}</p>`;
    const label = (text, right = "") => `<p class="section-label ts-label">${esc(text)}${right ? `<span class="ts-label__right">${esc(right)}</span>` : ""}</p>`;
    const field = (lab, name, value, { area = false, placeholder = "", max = 200 } = {}) => `<label class="field ts-field">${esc(lab)}${area
      ? `<textarea rows="3" name="${name}" data-draft="${name}" maxlength="${max}" placeholder="${esc(placeholder)}">${esc(value)}</textarea>`
      : `<input type="text" name="${name}" data-draft="${name}" maxlength="${max}" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off">`}</label>`;
    const row = (title, sub, action, { meta = "", on = false, extra = "", attrs = "" } = {}) =>
      `<button type="button" class="listrow ts-row ${on ? "is-on" : ""} ${extra}" data-act="${action}"${on ? ' aria-current="true"' : ""} ${attrs}><div class="listrow__main"><div class="listrow__title">${esc(title)}</div>${sub ? `<div class="listrow__sub">${esc(sub)}</div>` : ""}</div>${meta ? `<span class="listrow__meta ts-new">${esc(meta)}</span>` : ""}${chev}</button>`;
    const choice = (title, sub, value, on) => `<button type="button" role="radio" aria-checked="${on}" class="listrow ts-row ts-choice" data-act="pick-program" data-value="${esc(value)}"><div class="listrow__main"><div class="listrow__title">${esc(title)}</div>${sub ? `<div class="listrow__sub">${esc(sub)}</div>` : ""}</div><span class="ts-radio${on ? " is-on" : ""}" aria-hidden="true"></span></button>`;
    const head = (back, backAct, title, sub = "", action = "", actionAct = "") => `<div class="ts-bar">${back ? `<button type="button" class="back-link" data-act="${backAct}">${esc(back)}</button>` : "<span></span>"}${action ? `<button type="button" class="link-accent" data-act="${actionAct}">${esc(action)}</button>` : ""}</div>
      <div class="pagehead ts-head"><div class="pagehead__titles"><h2 class="page-title">${esc(title)}</h2>${sub ? `<p class="lede ts-sub">${esc(sub)}</p>` : ""}</div></div>`;
    const status = (text, extra = "") => `<div class="ts-status" role="status">${icon("check")}<div><p>${esc(text)}</p>${extra}</div></div>`;
    const pick = (text) => `<div class="ts-pick"><p>${esc(text)}</p></div>`;
    const linkLine = (link) => `<p class="share-setup__link" tabindex="0" data-role="link">${esc(link)}</p>`;

    /* ------------------------------------------------------------ the list panes */

    /** What a device marked as lost already holds again (sessions opened from a link): listed under the notice. */
    function lostHeld() {
      const rows = unassigned().map((update) => row(t("studio.clients.unassigned"), updateSummary(update), "open-unassigned",
        { on: S.view?.name === "open" && S.view.updateId === update.id, attrs: `data-id="${esc(update.id)}"` }))
        .concat(clients().map((c) => row(c.name, statusLine(c).text, "open-client", { on: c.id === S.view?.id, attrs: `data-id="${esc(c.id)}"` })));
      return rows.length ? `<div class="ts-rows ts-sec">${rows.join("")}</div>` : "";
    }

    function clientList() {
      if (S.lost) {
        return `<div class="pagehead ts-head"><div class="pagehead__titles"><h2 class="page-title">${esc(t("studio.nav.clients"))}</h2></div></div>
          <div class="ts-notice ts-notice--warn"><p class="ts-notice__title">${esc(t("studio.lost.title"))}</p><p>${esc(t("studio.lost.body"))}</p></div>
          ${caption(t("studio.lost.hint"), "ts-gap")}<div class="ts-actions">${btn("cta", t("studio.backup.import"), "import")}${btn("steel", t("studio.lost.empty"), "lost-empty")}</div>
          ${lostHeld()}`;
      }
      const all = clients();
      if (!all.length) {
        return `<div class="pagehead ts-head"><div class="pagehead__titles"><h2 class="page-title">${esc(t("studio.nav.clients"))}</h2></div></div>
          <div class="emptystate emptystate--today"><p class="emptystate__title">${esc(t("studio.clients.empty.title"))}</p><p class="emptystate__body">${esc(t("studio.clients.empty.body"))}</p>
          ${btn("cta", t("studio.clients.add"), "add")}${textLink(t("studio.first.import"), "import", "text-link--center")}</div>`;
      }
      const query = S.query.trim().toLocaleLowerCase(locale());
      const count = query ? "" : t(all.length === 1 ? "studio.clients.count.one" : "studio.clients.count.other", { n: all.length });
      const prompt = backupPrompt();
      const selected = S.view?.id;
      const safari = onIos() && !installed();
      return `<div class="pagehead ts-head"><div class="pagehead__titles"><h2 class="page-title">${esc(t("studio.nav.clients"))}</h2><p class="lede ts-sub" data-role="count">${esc(count)}</p></div>
          <div class="pagehead__actions"><button type="button" class="link-accent ts-add" data-act="add">${icon("plus")}${esc(t("studio.clients.add"))}</button></div></div>
        <div class="hist-search ts-search"><input type="search" data-role="search" value="${esc(S.query)}" placeholder="${esc(t("studio.clients.search"))}" aria-label="${esc(t("studio.clients.search"))}" autocomplete="off"></div>
        <div data-role="results">${clientResults(all, query, prompt, selected, safari)}</div>`;
    }

    function clientResults(all, query, prompt, selected, safari) {
      const shown = query ? all.filter((c) => c.name.toLocaleLowerCase(locale()).includes(query)) : all;
      return `<div class="ts-tools">${textLink(t("studio.link.title"), "link")}${!query && prompt.kind === "quiet" ? textLink(t("studio.clients.last_backup", { when: prompt.when }), "tab-backup", "ts-backupline") : ""}</div>
        ${!query && (prompt.kind === "never" || prompt.kind === "old")
    ? `<div class="ts-notice" role="status"><p>${esc(prompt.kind === "old" ? t("studio.backup.prompt_old", { when: prompt.when }) : t("studio.backup.prompt_never"))}</p>${textLink(t("settings.storage.backup_now"), "export")}</div>` : ""}
        ${safari && !query ? `<div class="ts-notice" role="note"><p>${esc(t("studio.safari.line"))}</p>${S.safariHow ? `<p class="ts-gap">${esc(t("studio.first.ios_how"))}</p>` : textLink(t("studio.safari.how"), "safari-how")}</div>` : ""}
        ${query && !shown.length ? `<div class="ts-none"><p>${esc(t("studio.clients.none", { q: S.query.trim() }))}</p>${textLink(t("studio.clients.clear_search"), "clear-search")}</div>` : ""}
        <div class="ts-rows">${query ? "" : unassigned().map((update) => row(t("studio.clients.unassigned"),
    `${updateSummary(update)}`, "open-unassigned", { on: S.view?.name === "open" && S.view.updateId === update.id, attrs: `data-id="${esc(update.id)}"` })).join("")}${shown.map((c) => {
    const line = statusLine(c);
    return row(c.name, line.text, "open-client", { meta: line.fresh ? t("studio.status.new") : "", on: c.id === selected, attrs: `data-id="${esc(c.id)}"` });
  }).join("")}</div>`;
    }

    function programList() {
      const programs = trainerPrograms();
      if (!programs.length) {
        return `<div class="pagehead ts-head"><div class="pagehead__titles"><h2 class="page-title">${esc(t("studio.programs.title"))}</h2></div></div>
          <div class="emptystate emptystate--today"><p class="emptystate__title">${esc(t("studio.programs.empty.title"))}</p><p class="emptystate__body">${esc(t("studio.programs.empty.body"))}</p>${btn("cta", t("studio.programs.new"), "new-program")}</div>`;
      }
      const trainer = ws()?.meta?.trainer;
      const used = (id) => {
        const n = usedBy(id);
        return t(n === 0 ? "studio.programs.used.none" : n === 1 ? "studio.programs.used.one" : "studio.programs.used.other", { n });
      };
      return `<div class="pagehead ts-head"><div class="pagehead__titles"><h2 class="page-title">${esc(t("studio.programs.title"))}</h2></div>
          <div class="pagehead__actions"><button type="button" class="link-accent ts-add" data-act="new-program">${icon("plus")}${esc(t("studio.programs.new"))}</button></div></div>
        <p class="lede ts-lede">${esc(t("studio.programs.lede"))}</p>
        <div class="ts-rows">${programs.map((program) => row(program.name, `${programMeta(program)} · ${used(program.id)}`, "open-program",
    { on: S.view?.name === "program" && S.view.id === program.id, attrs: `data-id="${esc(program.id)}"` })).join("")}</div>
        <section class="ts-sec">${label(t("studio.first.you_title"))}<div class="ts-rows">${row(trainer?.displayName || t("relay.share.name_label"), trainer?.registration || "", "trainer", { on: S.view?.name === "trainer" })}</div></section>`;
    }

    /* ------------------------------------------------------------ the main panes */

    function firstRun() {
      const ios = onIos() && !installed();
      const you = `<section class="ts-sec">${label(t("studio.first.you_title"))}
          ${field(t("relay.share.name_label"), "trainerName", drafts.trainerName ?? "", { max: 80 })}${field(t("relay.share.registration_label"), "trainerReg", drafts.trainerReg ?? "", { placeholder: t("relay.share.registration_placeholder"), max: 80 })}
          ${caption(t("studio.first.you_note"), "ts-gap")}</section>`;
      return `<p class="ts-eyebrow">${esc(t("studio.name"))}</p><h1 class="page-title ts-hero">${esc(t("studio.first.title"))}</h1>
        ${ios ? "" : `<p class="ts-body">${esc(t("studio.first.what"))}</p>`}
        <section class="ts-sec">${label(t("studio.first.where_title"))}<p class="ts-body">${esc(t("studio.first.where"))}</p><p class="ts-warn">${esc(t("studio.first.loss"))}</p></section>
        ${ios ? `<section class="ts-sec">${label(t("studio.first.ios_title"))}<p class="ts-body">${esc(t("studio.first.ios"))}</p>${caption(t("studio.first.ios_how"))}${caption(t("studio.first.ios_links"))}</section>` : ""}
        ${you}<div class="ts-actions">${btn("cta", t("studio.first.start"), "start")}${textLink(t("studio.first.import"), "import", "text-link--center")}</div>`;
    }

    function addClient() {
      const programs = trainerPrograms();
      const chosen = drafts.program ?? programs[0]?.id ?? null;
      return {
        main: `${head(t("studio.back.clients"), "back", t("studio.clients.add"))}
          ${field(t("studio.add.name"), "clientName", drafts.clientName ?? "", { max: 80 })}${caption(t("studio.add.name_note"), "ts-gap")}
          <section class="ts-sec">${label(t("studio.add.program_label"))}<div class="ts-rows" role="radiogroup" aria-label="${esc(t("studio.add.program_label"))}">
            ${programs.map((program) => choice(program.name, programMeta(program), program.id, program.id === chosen)).join("")}
            ${row(t("studio.add.build"), "", "new-program")}</div>${caption(t("studio.add.copy_note"), "ts-gap")}</section>`,
        foot: btn("cta", t("studio.add.next"), "add-continue", chosen && (drafts.clientName || "").trim() ? "" : "disabled"),
      };
    }

    function chooseProgram(c) {
      const programs = trainerPrograms();
      const current = programOf(c)?.sourceProgramId ?? null;
      const chosen = drafts.program ?? current ?? programs[0]?.id ?? null;
      return {
        main: `${head(t("studio.back.client", { name: first(c.name) }), "open-client-back", t("studio.client.replace_row"), c.name)}
          <section class="ts-sec">${label(t("studio.add.program_label"))}<div class="ts-rows" role="radiogroup" aria-label="${esc(t("studio.add.program_label"))}">
            ${programs.map((program) => choice(program.name, programMeta(program), program.id, program.id === chosen)).join("")}
            ${row(t("studio.add.build"), "", "new-program")}</div>${caption(t("studio.add.copy_note"), "ts-gap")}</section>`,
        foot: btn("cta", t("studio.add.next"), "choose-continue", chosen ? "" : "disabled"),
      };
    }

    function clientPage(c) {
      const name = first(c.name);
      const program = programOf(c);
      const handoff = handoffsOf(c.id)[0];
      const loads = program ? trainingDays(program.definition).reduce((n, day) => n + slotsOf(day).length, 0) : 0;
      const ask = c.backupPrompt === true
        ? `<div class="ts-notice" role="status"><p>${esc(t("studio.backup.prompt_added", { name }))}</p><div class="ts-notice__actions">${textLink(t("settings.storage.backup_now"), "export")}${textLink(t("summary.backup.dismiss"), "not-now")}</div></div>` : "";
      let state = "";
      if (handoff) {
        const live = Date.parse(handoff.expiresAt) > now().getTime();
        const line = live ? t("studio.status.handoff_link", { when: when(handoff.sentAt), date: dateLong(handoff.expiresAt) })
          : t("studio.status.link_expired", { date: dateShort(handoff.expiresAt) });
        state = status(line, `${caption(t("studio.client.cant_tell"))}${live && S.links.has(c.id) ? textLink(t("studio.client.show_link"), "show-link") : ""}`)
          + caption(t("studio.client.waiting", { name }), "ts-gap");
      } else {
        state = status(statusLine(c).text);
      }
      const rows = program
        ? row(t("studio.client.program_row"), program.name, "client-program")
          + row(t("studio.loads.title"), counted("studio.client.loads_row.other", null, { n: c.startingLoads.length, m: loads }), "loads")
          + row(t("studio.client.new_link"), "", "loads")
          + row(t("studio.client.replace_row"), "", "choose")
        : row(t("studio.client.program_row"), t("studio.status.no_link"), "choose");
      return {
        main: `${head(t("studio.back.clients"), "back", c.name, program ? `${program.name} · ${programMeta(program)}` : "")}
          ${ask}${state}
          <div class="ts-rows ts-sec">${rows}${row(t("studio.client.rename"), "", "rename")}</div>
          <div class="ts-sec">${textLink(t("studio.client.remove"), "remove", "ts-danger")}</div>`,
      };
    }

    /** A client who sent sessions: what the trainer wants to know about the sessions they did not see (slice 6). */
    function reviewPage(c) {
      const name = first(c.name);
      const program = programOf(c);
      const data = reviewOf(c.id);
      const top = head(t("studio.back.clients"), "back", c.name, program ? `${program.name} · ${programMeta(program)}` : "");
      if (!data) return { main: top, loading: true };
      if (!data.ok) return { refused: data.code || "invalid-stored-data" };
      const { review: r, sessions } = data;
      const trained = data.program;
      const large = doc.documentElement.classList.contains("ts-large");
      const ask = c.backupPrompt === true
        ? `<div class="ts-notice" role="status"><p>${esc(t("studio.backup.prompt_added", { name }))}</p><div class="ts-notice__actions">${textLink(t("settings.storage.backup_now"), "export")}${textLink(t("summary.backup.dismiss"), "not-now")}</div></div>` : "";
      const range = counted("studio.review.range", sessions.length, { n: sessions.length, from: dayLong(sessions.at(-1).session.date), to: dayLong(sessions[0].session.date) });
      const sent = liveUpdateLink(c);
      const pending = unsentChanges(c, data);
      const sentCount = sent ? changesFor(c, data).length : 0;
      let state = status(range);
      if (sent) {
        const changed = sentCount ? `${t(sentCount === 1 ? "studio.update.sent_changes.one" : "studio.update.sent_changes.other", { n: sentCount })} · ` : "";
        const held = S.links.get(c.id);
        state = status(t("studio.status.update_link", { when: when(sent.sentAt), date: dateLong(sent.expiresAt) }),
          `${caption(changed + t("studio.update.next_sessions", { name }))}${held?.kind === "update" ? textLink(t("studio.client.show_link"), "show-link") : ""}`);
      }

      // Attendance: one row per week, one column per training day of the program the client trained with last. With
      // large text the day names keep their words and the grid scrolls inside its own block, never the page.
      const days = trainingDays(trained?.definition);
      const done = r.attendance.reduce((sum, row) => sum + row.done, 0);
      const planned = r.attendance.reduce((sum, row) => sum + row.planned, 0);
      const cell = (on, week = null, day = null) => `<span class="ts-att__cell${on ? " is-done" : ""}" role="img" aria-label="${esc(t(on ? "studio.review.att_done" : "studio.review.att_missed"))}"${week ? ` data-week="${week}" data-day="${esc(day)}"` : ""}></span>`;
      const grid = `<div class="ts-att" role="table" style="--ts-days:${Math.max(days.length, 1)}"><span></span>${days.map((day) => `<span class="ts-att__h">${esc(dayName(day, trained.definition))}</span>`).join("")}<span></span>
          ${r.attendance.map((row) => `<span class="ts-att__w">${esc(t("studio.review.week_short", { n: row.week }))}</span>${days.map((day) => cell(row.sessions.some((entry) => entry.day === day.name), row.week, day.name)).join("")}<span class="ts-att__n">${row.done}/${row.planned}</span>`).join("")}</div>`;
      const attendance = `<section class="ts-sec" data-role="attendance">${label(t("studio.review.attendance"), t("studio.review.att_total", { n: done, m: planned }))}
        <div class="ts-att-wrap"${large ? ` tabindex="0" role="region" aria-label="${esc(t("studio.review.attendance"))}"` : ""}>${grid}</div>
        <p class="ts-legend">${cell(true)}${esc(t("studio.review.att_done"))}${cell(false)}${esc(t("studio.review.att_missed"))}</p></section>`;

      // The client's notes, newest first, each headed by the exercise it is about. A long history shows the newest
      // and leads to All sessions, where every note sits on its session.
      const bySession = new Map(sessions.map((entry) => [entry.session.id, entry]));
      const notes = [
        ...r.exercises.flatMap((exercise) => exercise.notes.map((note) => ({ ...note, on: noteTitle(exercise, bySession.get(note.sessionId)?.program) }))),
        ...r.sessionNotes.map((note) => ({ ...note, on: t("studio.review.session_note") })),
      ].sort((a, b) => b.date.localeCompare(a.date) || (bySession.get(b.sessionId)?.session.completedAt || "").localeCompare(bySession.get(a.sessionId)?.session.completedAt || ""));
      const allSessions = counted("studio.review.all.other", sessions.length, { n: sessions.length });
      const notesHtml = notes.length ? `<section class="ts-sec" data-role="notes">${label(t("studio.review.notes", { name }))}${notes.slice(0, NOTES_SHOWN).map((note) => {
        const entry = bySession.get(note.sessionId);
        const day = entry ? loggedDayName(entry.session.day, entry.program.definition) : "";
        return `<div class="ts-note" data-date="${esc(note.date)}"><p class="ts-note__on">${esc(note.on)}</p><p class="ts-note__meta">${esc(t("studio.review.note_meta", { day, date: dayLong(note.date) }))}</p><p class="ts-quote">${esc(note.text)}</p></div>`;
      }).join("")}${notes.length > NOTES_SHOWN ? textLink(allSessions, "sessions", "ts-gap") : ""}</section>` : "";

      // Loads since the first week: the best working set of the exercise's first week and of its latest week, compared
      // like with like (per side, or assistance, named under the exercise with the app's own words).
      const order = new Map(days.flatMap((day) => slotsOf(day)).map((slot, index) => [slot.id, index]));
      const loads = r.exercises.map((exercise) => ({ exercise, loaded: exercise.loadByWeek.filter((cellValue) => cellValue.topLoad !== null) }))
        .filter((entry) => entry.loaded.length)
        .sort((a, b) => (order.get(a.exercise.slotId) ?? 1e6) - (order.get(b.exercise.slotId) ?? 1e6));
      const down = approved("studio.review.loads_note.down");
      const loadRows = loads.map(({ exercise, loaded }) => {
        const was = loaded[0].topLoad, nowLoad = loaded.at(-1).topLoad;
        const trend = nowLoad > was ? "up" : nowLoad === was ? "same" : "down";
        const mark = trend === "up" ? `<span class="ts-up" aria-hidden="true">↑</span>` : trend === "same" ? `<span class="ts-flat" aria-hidden="true">=</span>`
          : down ? `<span class="ts-down" aria-hidden="true">↓</span>` : "";
        const n = exercise.notes.length;
        const kind = LOAD_KIND_WORDS[exercise.loadKind] ? `<span class="ts-table__kind">${esc(t(LOAD_KIND_WORDS[exercise.loadKind]))}</span>` : "";
        const tag = n ? `<span class="ts-table__note">${esc(t(n === 1 ? "studio.review.has_note" : "studio.review.has_note.other", { n }))}</span>` : "";
        return { name: noteTitle(exercise, trained), kind, tag, was, nowLoad, mark, trend, key: exercise.key, slotId: exercise.slotId };
      });
      const loadsBody = large
        ? `<div class="ts-loads">${loadRows.map((entry) => `<div class="ts-loads__row" data-trend="${entry.trend}" data-key="${esc(entry.key)}" data-slot="${esc(entry.slotId)}"><p class="ts-loads__name">${esc(entry.name)}${entry.kind}${entry.tag}</p>
            <p class="ts-loads__figs"><span class="ts-loads__fig ts-num--was" data-role="load-was">${esc(t("studio.review.w1"))} <b class="ts-num">${esc(kg(entry.was))}</b></span><span class="ts-loads__to" aria-hidden="true">→</span><span class="ts-loads__fig" data-role="load-now">${esc(t("studio.review.now"))} ${entry.mark}<b class="ts-num">${esc(kg(entry.nowLoad))}</b></span></p></div>`).join("")}</div>`
        : `<table class="ts-table"><thead><tr><th>${esc(t("studio.review.col_exercise"))}</th><th>${esc(t("studio.review.w1"))}</th><th>${esc(t("studio.review.now"))}</th></tr></thead><tbody>
          ${loadRows.map((entry) => `<tr data-trend="${entry.trend}" data-key="${esc(entry.key)}" data-slot="${esc(entry.slotId)}"><td>${esc(entry.name)}${entry.kind}${entry.tag}</td><td class="ts-num ts-num--was" data-role="load-was">${esc(kg(entry.was))}</td><td class="ts-num" data-role="load-now">${entry.mark}${esc(kg(entry.nowLoad))}</td></tr>`).join("")}</tbody></table>`;
      const loadsHtml = loads.length ? `<section class="ts-sec" id="tsLoads" data-role="loads">${label(t("studio.review.loads"))}${loadsBody}
        ${caption(down ? `${t("studio.review.loads_note")} ${t("studio.review.loads_note.down")}` : t("studio.review.loads_note"))}</section>` : "";

      // Effort: three counts of reps left, as the client logged them.
      const e = r.effortCounts;
      const most = Math.max(e.low, e.mid, e.high, 1);
      const effortHtml = e.rated ? `<section class="ts-sec" data-role="effort">${label(t("studio.review.effort"))}${caption(counted("studio.review.effort_sub", e.rated, { name, n: e.rated }))}
        <div class="ts-effort">${[["studio.review.effort_0", e.low, "low"], ["studio.review.effort_2", e.mid, "mid"], ["studio.review.effort_4", e.high, "high"]].map(([key, n, band]) =>
          `<div class="ts-effort__row" data-band="${band}" data-count="${n}"><span>${esc(t(key))}</span><span class="ts-effort__bar"><i style="width:${Math.round(n / most * 100)}%"></i></span><span class="ts-num">${esc(counted("studio.review.sets", n, { n }))}</span></div>`).join("")}</div></section>` : "";

      // The client's actions. Starting loads and a new link stay reachable; a program changed here and not sent yet
      // says how many changes the client would see.
      const loadsCount = program ? trainingDays(program.definition).reduce((n, day) => n + slotsOf(day).length, 0) : 0;
      const rows = row(allSessions, "", "sessions")
        + (program ? row(t("studio.client.program_row"), !pending ? program.name : `${program.name} · ${t(pending === 1 ? "studio.update.count.one" : "studio.update.count.other", { n: pending })}`, "adjust", { attrs: 'data-focus="review-program-adjust"' })
            + row(t("studio.loads.title"), counted("studio.client.loads_row.other", null, { n: c.startingLoads.length, m: loadsCount }), "loads")
            + row(t("studio.client.new_link"), "", "new-update-link")
            + row(t("studio.client.replace_row"), "", "choose")
          : row(t("studio.client.program_row"), t("studio.status.no_link"), "choose"))
        + row(t("studio.client.rename"), "", "rename");
      return {
        main: `${top}${ask}${state}${attendance}${notesHtml}${loadsHtml}${effortHtml}
          <div class="ts-rows ts-sec">${rows}</div>
          <div class="ts-sec">${textLink(t("studio.client.remove"), "remove", "ts-danger")}</div>`,
        foot: program ? btn(sent ? "steel" : "cta", t("studio.review.adjust"), "adjust", 'data-focus="review-footer-adjust"') : "",
        updated: Boolean(sent),
      };
    }

    /** The movement performed, using its catalogue or custom name when available. */
    function noteTitle(exercise, program) {
      const id = exercise.libraryId;
      return id && (library.has(id) || program?.customExercises?.some((custom) => custom.id === id))
        ? exerciseName(program, id) : exercise.name;
    }

    /** All sessions, newest first; one opened to every working set as logged, with the note on its exercise. */
    function sessionsPage(c) {
      const data = reviewOf(c.id);
      const name = first(c.name);
      if (data && !data.ok) return { refused: data.code || "invalid-stored-data" };
      if (!data) return { main: head(t("studio.back.client", { name }), "open-client-back", t("studio.sessions.title"), c.name), loading: true };
      const { sessions } = data;
      const range = counted("studio.review.range", sessions.length, { n: sessions.length, from: dayLong(sessions.at(-1).session.date), to: dayLong(sessions[0].session.date) });
      const list = sessions.map(({ session, program }) => {
        const working = session.sets.filter(isWorking);
        const groups = [];
        for (const set of working) {
          const key = `${set.exerciseId}\u0000${set.performedName || ""}`;
          let group = groups.find((entry) => entry.key === key);
          if (!group) groups.push(group = { key, name: loggedName(set, program), sets: [], note: "" });
          group.sets.push(set);
          if (set.note && !group.note) group.note = set.note;
        }
        const title = `${sessionDate(session.date)} · ${loggedDayName(session.day, program.definition)}`;
        const sub = counted("studio.sessions.row_sub", null, { e: groups.length, s: working.length });
        const open = S.openSession === session.id;
        const head2 = `<button type="button" class="listrow ts-row" data-act="toggle-session" data-id="${esc(session.id)}" aria-expanded="${open}"><div class="listrow__main"><div class="listrow__title">${esc(title)}</div><div class="listrow__sub">${esc(sub)}</div></div><span class="chevron${open ? " ts-chev-down" : ""}" aria-hidden="true"></span></button>`;
        if (!open) return `<div class="ts-session">${head2}</div>`;
        return `<div class="ts-session is-open">${head2}${session.notes?.trim() ? `<div class="ts-set"><p class="ts-quote">${esc(session.notes.trim())}</p></div>` : ""}${groups.map((group) => {
          const last = group.sets.at(-1);
          const line = `${setsHtml(group.sets)}${last.rir !== null ? ` · ${esc(t("studio.sessions.left", { n: last.rir }))}` : ""}`;
          return `<div class="ts-set"><p class="ts-set__name">${esc(group.name)}</p><p class="ts-num ts-set__line" data-role="sets">${line}</p>${group.note ? `<p class="ts-quote">${esc(group.note)}</p>` : ""}</div>`;
        }).join("")}</div>`;
      }).join("");
      return { main: `${head(t("studio.back.client", { name }), "open-client-back", t("studio.sessions.title"), `${c.name} · ${range}`)}<div class="ts-rows">${list}</div>` };
    }

    /** Reps as the app shows them: a partial count after the full reps, smaller, with its spoken name. */
    function repsHtml(full, partial) {
      const shown = full === null ? "–" : kg(full);
      if (!partial) return esc(shown);
      const spoken = t("partials.spoken", { full: t(full === 1 ? "partials.spoken_full.one" : "partials.spoken_full.many", { n: shown }),
        partial: t(partial === 1 ? "partials.spoken_partial.one" : "partials.spoken_partial.many", { n: kg(partial) }) });
      return `<span role="img" aria-label="${esc(spoken)}">${esc(shown)}<span class="partial-reps">+${esc(kg(partial))}</span></span>`;
    }
    const UNIT_WORDS = { kg: " kg", metres: " m", seconds: " s" };
    /** Every working set of one exercise as the client logged it, the way the app's History writes it: "165 kg × 8, 7+2"
     *  for loads and reps; otherwise each set with its own figures named ("1: Load per side: 20 kg · Reps per side: 8"). */
    function setsHtml(sets) {
      const figures = sets.map((set) => ({ set, f: win.TauriferStudioReview.setFigures(set) }));
      const plain = figures.every(({ f }) => (f.loadKind === null || f.loadKind === "loadKg") && (f.repsKind === null || f.repsKind === "reps")
        && f.records.every((record) => record.semantic === "loadKg" || record.semantic === "reps"));
      if (plain) {
        const runs = [];
        for (const { f } of figures) {
          const last = runs.at(-1);
          const reps = repsHtml(f.reps, f.partialReps);
          if (last && last.load === f.load) last.reps.push(reps);
          else runs.push({ load: f.load, reps: [reps] });
        }
        return runs.map((entry) => (entry.load === null ? entry.reps.join(", ") : `${esc(kg(entry.load))} kg × ${entry.reps.join(", ")}`)).join(" · ");
      }
      return figures.map(({ set, f }) => `${esc(set.set)}: ${(f.records.length ? f.records : [{ semantic: "loadKg", value: f.load, unit: "kg" }, { semantic: "reps", value: f.reps, unit: "reps" }])
        .filter((record) => record.value !== null && METRIC_WORDS[record.semantic])
        .map((record) => `${esc(t(METRIC_WORDS[record.semantic]))}: ${record.semantic === "reps" ? repsHtml(record.value, f.partialReps) : esc(kg(record.value))}${esc(UNIT_WORDS[record.unit] || "")}`).join(" · ")}`).join("; ");
    }

    /** The update's program, day and exercise changes share the same row layout. */
    function diffHtml(c, changes) {
      const program = programOf(c);
      const before = reviewOf(c.id)?.program;
      const beforeDays = new Map(before?.definition.days.map((day) => [day.id, day]));
      const days = new Map(program.definition.days.map((day) => [day.id, day]));
      const slots = new Map(trainingDays(program.definition).flatMap((day) => slotsOf(day)).map((slot) => [slot.id, slot]));
      const beforeSlots = new Map(trainingDays(before?.definition).flatMap((day) => slotsOf(day)).map((slot) => [slot.id, slot]));
      const loads = new Map(c.startingLoads.map((entry) => [entry.slotId, entry.openingKg]));
      const row = (kind, name, { day = "", was = "", now = "" } = {}) =>
        `<div class="ts-diff__row" data-change="${esc(kind)}">${day ? `<p class="ts-diff__day">${esc(day)}</p>` : ""}<p class="ts-diff__name">${kind === "removed" ? `<s>${esc(name)}</s>` : esc(name)}</p><span class="ts-diff__tag">${esc(t(`relay.update.tag.${kind}`))}</span>${was ? `<p class="ts-diff__was"><s>${esc(was)}</s></p>` : ""}${now ? `<p class="ts-diff__now">${esc(now)}</p>` : ""}</div>`;
      const block = ({ definition }) => [
        definition.cycles === 1 ? t("entry.review.block.week_one") : t("entry.review.block.weeks", { n: definition.cycles }),
        ...(definition.deloadCycles || []).map((n) => t("entry.review.block.deload", { n })),
        definition.request?.periodization ? t(`entry.review.block.pattern.${definition.request.periodization}`) : "",
      ].filter(Boolean).join(" · ");
      const rest = (slot) => slot?.prescriptionsByCycle?.[0]?.sets?.[0]?.restSeconds;
      const restLabel = (seconds) => seconds == null ? "" : `${t("rest.inline.label")} ${t("entry.review.sheet.seconds", { n: seconds })}`;
      const dayKind = (day) => day.kind === "rest" ? t("entry.review.rest_title") : "";
      return `<div class="ts-diff">${changes.map((change) => {
        const { kind, dayId, slotId } = change;
        if (!dayId) {
          const oldBlock = block(before), newBlock = block(program);
          const was = [before.name !== program.name ? before.name : "", oldBlock !== newBlock ? oldBlock : ""].filter(Boolean).join(" · ");
          return row(kind, program.name, { was, now: oldBlock !== newBlock ? newBlock : "" });
        }
        const day = days.get(dayId), oldDay = beforeDays.get(dayId);
        if (!slotId) {
          const name = day ? dayName(day, program.definition) : dayName(oldDay, before.definition);
          const oldName = oldDay ? dayName(oldDay, before.definition) : "";
          const kindChanged = day && oldDay && day.kind !== oldDay.kind;
          return row(kind, name, { was: [oldName !== name ? oldName : "", kindChanged ? dayKind(oldDay) : ""].filter(Boolean).join(" · "),
            now: dayKind(day || oldDay) });
        }
        const dayLabel = day ? dayName(day, program.definition) : dayName(oldDay, before.definition);
        const name = exerciseName(kind === "removed" ? before : program, change.exerciseId);
        if (kind === "removed") return row(kind, name, { day: dayLabel });
        const slot = slots.get(slotId), oldSlot = beforeSlots.get(slotId);
        const restChanged = kind === "changed" && rest(slot) !== rest(oldSlot);
        const figures = prescription(slot);
        const old = oldSlot ? prescription(oldSlot) : "";
        const now = [figures, restChanged ? restLabel(rest(slot)) : "", loads.has(slotId) ? `${kg(loads.get(slotId))} kg` : ""].filter(Boolean).join(" · ");
        const was = kind === "swapped" ? exerciseName(before, change.previousExerciseId)
          : [old !== figures ? old : "", restChanged ? restLabel(rest(oldSlot)) : ""].filter(Boolean).join(" · ");
        return row(kind, name, { day: dayLabel, was, now });
      }).join("")}</div>`;
    }

    /** The trainer's unsent changes could not be carried onto what the client trains now (owner, 2026-11-29). */
    const clientChangedNotice = (c) => (S.clientChanged.has(c.id)
      ? `<div class="ts-notice" role="status" data-role="client-changed"><p>${esc(t("studio.adjust.client_changed", { name: first(c.name) }))}</p></div>` : "");

    /** The update for a client: what changed and a message, then the link (QR, Copy, Share), or Try again. */
    function updatePage(c) {
      const name = first(c.name);
      const program = programOf(c);
      const v = S.view;
      const data = reviewOf(c.id);
      if (data && !data.ok) return { refused: data.code || "invalid-stored-data" };
      if (!program || !data) return { main: head(t("studio.back.client", { name }), "open-client-back", t("studio.update.title", { name })), loading: !data };
      const changes = changesFor(c, data);
      const count = `<p class="ts-strong${v.phase === "unavailable" ? " ts-gap" : ""}">${esc(t(changes.length === 1 ? "studio.update.count.one" : "studio.update.count.other", { n: changes.length }))}</p>`;
      if (v.phase === "preparing") {
        return { main: `${head("", "", t("studio.update.title", { name }), program.name)}<p class="ts-busy ts-caption" role="status">${esc(t("relay.share.preparing"))}</p>`,
          foot: `<button type="button" class="btn btn--steel" disabled>${esc(t("program.share_setup_copy"))}</button><button type="button" class="btn btn--cta btn--noarrow" disabled>${esc(t("program.share_setup_share"))}</button>`, footRow: true };
      }
      if (v.phase === "ready") {
        return {
          main: `${head("", "", t("studio.update.title", { name }), program.name, t("dialog.done"), "open-client-back")}
            <div class="ts-qr" role="img" aria-label="${esc(t("studio.update.title", { name }))}">${Qr.toSvg(v.link)}</div>
            ${caption(t("studio.update.qr_hint", { name }), "ts-caption--center")}
            <p class="ts-strong ts-gap">${esc(t("relay.share.expiry", { date: dateLong(v.expiresAt) }))}</p>
            ${caption(t("studio.update.next_sessions", { name }))}${linkLine(v.link)}`,
          foot: btn("steel", t("program.share_setup_copy"), "copy") + btn("cta", t("program.share_setup_share"), "share"), footRow: true,
        };
      }
      if (v.phase === "unavailable") {
        return {
          main: `${head(t("studio.back.client", { name }), "open-client-back", t("studio.update.title", { name }), program.name)}
            <p class="ts-warn" role="status">${esc(t("relay.send.unavailable"))}</p>${caption(t("relay.send.unavailable_hint"))}${caption(t("studio.update.unavailable_saved"))}
            ${clientChangedNotice(c)}${count}${diffHtml(c, changes)}`,
          foot: btn("cta", t("relay.retry"), "update-retry"),
        };
      }
      const message = drafts.updateMessage ?? c.updateMessage ?? "";
      return {
        main: `${head(t("studio.back.client", { name }), "open-client-back", t("studio.update.title", { name }), program.name)}
          ${clientChangedNotice(c)}${count}${diffHtml(c, changes)}
          ${field(t("studio.message_to", { name }), "updateMessage", message, { area: true, max: 1000 })}
          ${caption(t("studio.update.choice_note", { name }), "ts-gap")}`,
        foot: btn("cta", t("studio.update.create"), "update-create", canSendUpdate(c, data) ? "" : "disabled") + btn("steel", t("program.editor.keep_editing"), "adjust"),
      };
    }

    /** A sessions link opened in a browser that has no client list: say only what this browser knows; save nothing. */
    function browserPage() {
      return `<p class="ts-eyebrow">${esc(t("studio.name"))}</p><h1 class="page-title ts-hero">${esc(t("studio.browser.title"))}</h1>
        <p class="ts-body">${esc(t("studio.browser.body"))}</p>${caption(t("studio.browser.hint"))}
        ${linkLine(S.view.link)}
        <div class="ts-actions">${btn("cta", t("program.share_setup_copy"), "copy")}${btn("steel", t("studio.browser.continue"), "browser-continue")}</div>`;
    }

    function renamePage(c) {
      return {
        main: `${head(t("studio.back.client", { name: first(c.name) }), "open-client-back", t("studio.client.rename_title"))}
          ${field(t("studio.add.name"), "renameName", drafts.renameName ?? c.name, { max: 80 })}${caption(t("studio.add.name_note"), "ts-gap")}`,
        foot: btn("cta", t("studio.client.save"), "rename-save"),
      };
    }

    function loadsPage(c) {
      const program = programOf(c);
      const name = first(c.name);
      const loads = drafts.loads || (drafts.loads = Object.fromEntries(c.startingLoads.map((entry) => [entry.slotId, String(entry.openingKg)])));
      const fmt = new Intl.NumberFormat(locale(), { maximumFractionDigits: 3, useGrouping: false });
      const days = trainingDays(program.definition).map((day) => {
        const slots = slotsOf(day);
        const set = slots.filter((slot) => (loads[slot.id] || "").trim() !== "").length;
        return `<section class="ts-sec">${label(dayName(day, program.definition), t("studio.loads.set_count", { n: set, m: slots.length }))}${slots.map((slot) => {
          const exercise = exerciseName(program, slot.exerciseId);
          const raw = loads[slot.id] ?? "";
          const shown = /^\d+(\.\d+)?$/u.test(raw) ? fmt.format(Number(raw)) : raw;
          return `<div class="ts-load"><div class="ts-load__main"><p class="ts-load__name">${esc(exercise)}</p><p class="ts-load__rx">${esc(prescription(slot))}</p></div><label class="ts-load__field"><input type="text" inputmode="decimal" data-load="${esc(slot.id)}" value="${esc(shown)}" aria-label="${esc(t("studio.loads.kg_aria", { exercise }))}"${S.invalid?.has(slot.id) ? ' aria-invalid="true"' : ""}><span>kg</span></label></div>`;
        }).join("")}</section>`;
      }).join("");
      const back = S.view.from === "add" ? t("studio.back.client", { name: t("studio.clients.add") }) : t("studio.back.client", { name });
      return {
        main: `${head(back, "open-client-back", t("studio.loads.title"), `${c.name} · ${program.name}`)}
          ${caption(t("studio.loads.lede", { name }))}${days}
          <section class="ts-sec">${field(t("studio.message_to", { name }), "message", drafts.message ?? "", { area: true, max: 1000 })}</section>`,
        foot: btn("cta", t("relay.share.create"), "create-link"),
      };
    }

    function handoffPage(c) {
      const name = first(c.name);
      const program = programOf(c);
      const v = S.view;
      const top = head("", "", t("studio.handoff.title", { name }), program ? `${program.name} · ${programMeta(program)}` : "", v.phase === "preparing" ? "" : t("dialog.done"), "open-client-back");
      if (v.phase === "preparing") {
        return { main: `${top}<p class="ts-busy ts-caption" role="status">${esc(t("relay.share.preparing"))}</p>`,
          foot: `<button type="button" class="btn btn--steel" disabled>${esc(t("program.share_setup_copy"))}</button><button type="button" class="btn btn--cta btn--noarrow" disabled>${esc(t("program.share_setup_share"))}</button>`, footRow: true };
      }
      if (v.phase === "ready") {
        return {
          main: `${top}<div class="ts-qr" role="img" aria-label="${esc(t("studio.handoff.title", { name }))}">${Qr.toSvg(v.link)}</div>
            ${caption(t("studio.handoff.qr_hint", { name }), "ts-caption--center")}
            <p class="ts-strong ts-gap">${esc(t("relay.share.expiry", { date: dateLong(v.expiresAt) }))}</p>
            ${caption(t("studio.handoff.scope"))}${linkLine(v.link)}`,
          foot: btn("steel", t("program.share_setup_copy"), "copy") + btn("cta", t("program.share_setup_share"), "share"), footRow: true,
        };
      }
      if (v.phase === "fits") {
        return {
          main: `${top}<p class="ts-warn" role="status">${esc(t("studio.handoff.unavailable_fits"))}</p>${linkLine(v.link)}
            ${caption(t("studio.handoff.unavailable_saved", { name }))}${textLink(t("relay.retry"), "retry")}`,
          foot: btn("steel", t("program.share_setup_copy"), "copy") + btn("cta", t("program.share_setup_share"), "share"), footRow: true,
        };
      }
      return {
        main: `${top}<p class="ts-warn" role="status">${esc(t("relay.share.unavailable_file"))}</p>
          ${caption(t("studio.handoff.unavailable_saved", { name }))}${textLink(t("relay.retry"), "retry")}`,
        foot: btn("steel", t("program.share_setup_file"), "share-file"),
      };
    }

    function trainerPage() {
      const trainer = ws()?.meta?.trainer;
      return {
        main: `${head(t("studio.programs.title"), "back", t("studio.first.you_title"))}
          ${field(t("relay.share.name_label"), "trainerName", drafts.trainerName ?? trainer?.displayName ?? "", { max: 80 })}
          ${field(t("relay.share.registration_label"), "trainerReg", drafts.trainerReg ?? trainer?.registration ?? "", { placeholder: t("relay.share.registration_placeholder"), max: 80 })}
          ${caption(t("relay.share.attribution_note"), "ts-gap")}`,
        foot: btn("cta", t("studio.client.save"), "trainer-save"),
      };
    }

    function linkPage() {
      const v = S.view;
      const paste = `<section class="ts-sec">${field(t("studio.link.paste_label"), "pasted", drafts.pasted ?? "", { placeholder: `${win.location.origin}/#r=…`, max: 400 })}${v.mode === "invalid" ? `<p class="ts-warn" role="alert">${esc(t("studio.link.paste_invalid"))}</p>` : ""}<div class="ts-actions">${btn("steel", t("studio.link.open"), "paste-open")}</div></section>`;
      const top = head(t("studio.back.clients"), "back", t("studio.link.title"));
      if (v.mode === "scan") {
        return {
          main: `${head(t("studio.back.client", { name: t("studio.link.title") }), "link", t("studio.link.scan"))}
            <div class="ts-camera" role="img" aria-label="${esc(t("studio.link.scan"))}"><video data-role="camera" muted playsinline></video><span></span></div>
            ${caption(t("studio.link.scan_hint"), "ts-caption--center")}${caption(t("studio.link.scan_local"), "ts-caption--center")}`,
          foot: btn("steel", t("dialog.import.cancel"), "link"),
        };
      }
      if (v.mode === "refused") return { main: `${top}<p class="ts-warn" role="status">${esc(t("studio.link.camera_refused"))}</p>${caption(t("studio.link.camera_refused_hint"))}${paste}` };
      if (v.mode === "not-taurifer") return { main: `${top}<p class="ts-warn" role="status">${esc(t("studio.link.not_taurifer"))}</p><div class="ts-actions">${btn("cta", t("studio.link.scan_again"), "scan")}</div>${paste}` };
      return { main: `${top}${caption(t("studio.link.lede"))}<div class="ts-actions">${btn("cta", t("studio.link.scan"), "scan")}</div>${paste}` };
    }

    function backupPage() {
      const meta = ws()?.meta;
      const last = meta?.lastBackupAt;
      const progs = trainerPrograms().length;
      const lang = S.lang === "pt" ? "Português" : "English";
      const theme = t(`settings.appearance.${S.theme}`);
      return `<div class="pagehead ts-head"><div class="pagehead__titles"><h2 class="page-title">${esc(t("studio.nav.backup"))}</h2></div></div>
        <div class="ts-notice ts-notice--warn"><p class="ts-notice__title">${esc(t("studio.backup.warning_title"))}</p><p>${esc(t("studio.backup.warning"))}</p></div>
        ${last ? `<div class="ts-status ts-gap" role="status">${icon("check")}<div><p>${esc(counted("studio.backup.last", null, { when: when(last), n: clients().length, p: progs }))}</p></div></div>`
    : `<p class="ts-strong ts-gap">${esc(t("settings.storage.last_backup_never"))}</p>`}
        <div class="ts-actions">${btn(last ? "steel" : "cta", t("studio.backup.export"), "export", studio.isEmpty ? "disabled" : "")}</div>${caption(t("studio.backup.export_sub"), "ts-gap")}
        <div class="ts-rows ts-sec">${row(t("studio.backup.import"), t("studio.backup.import_sub"), "import")}</div>
        <section class="ts-sec">${label(t("studio.backup.site_title"))}<div class="ts-rows">${row(t("settings.language"), lang, "language")}${row(t("settings.appearance"), theme, "appearance")}</div>
          ${caption(t("studio.backup.device"), "ts-gap")}</section>`;
    }

    /* ------------------------------------------------------------ drawing */

    const host = doc.querySelector("#studio");
    const nav = doc.querySelector("body > nav");
    const dialog = doc.querySelector("#studioDialog");
    const fileInput = doc.querySelector("#studioImport");
    S.openedAt = now().getTime();

    function current() {
      const v = S.view;
      if (!v) return null;
      const c = v.id ? client(v.id) : null;
      if (v.id && !c && !["program", "open"].includes(v.name)) return null;
      if (v.name === "add") return addClient();
      if (v.name === "client") return updatesOf(c.id).length ? reviewPage(c) : clientPage(c);
      if (v.name === "sessions") return sessionsPage(c);
      if (v.name === "update") return updatePage(c);
      if (v.name === "rename") return renamePage(c);
      if (v.name === "choose") return chooseProgram(c);
      if (v.name === "loads") return programOf(c) ? loadsPage(c) : clientPage(c);
      if (v.name === "handoff") return handoffPage(c);
      if (v.name === "trainer") return trainerPage();
      if (v.name === "link") return linkPage();
      if (v.name === "program") return editorPage();
      if (v.name === "open") return openPage();
      if (v.name === "assign-new") return assignNewPage();
      if (v.name === "new-start") return newStartPage();
      return null;
    }

    function render() {
      if (S.refused) return;
      const html = doc.documentElement;
      const wide = media(WIDE).matches;
      html.classList.add("ts");
      html.classList.toggle("ts-wide", wide);
      html.lang = S.lang === "pt" ? "pt-BR" : "en";
      doc.title = t("studio.name");
      const size = parseFloat(win.getComputedStyle(html).fontSize) || 16;
      html.classList.toggle("ts-large", size >= 24);

      let list = "", main = null, foot = "", footRow = false, single = false, bare = false, placeholder = "";
      S.page = null;
      if (S.view?.name === "browser") {
        bare = true; single = true; main = browserPage();
      } else if (S.first) {
        bare = true; single = true; main = firstRun();
      } else if (S.tab === "backup") {
        single = true; main = backupPage();
      } else {
        list = S.tab === "programs" ? programList() : clientList();
        const page = S.lost && S.tab === "clients" && !S.view ? null : current();
        // Records this device cannot read: slice 5's page for an unreadable list, never an older screen in its place.
        if (page?.refused) { S.refused = true; stopCamera(); disposeEditor(); mountRefusal({ document: doc, window: win, code: page.refused }); return; }
        if (page) { main = page.main; foot = page.foot || ""; footRow = !!page.footRow; S.page = page; }
        else if (S.tab === "clients" && !S.lost && clients().length) placeholder = pick(t("studio.clients.pick"));
        else if (S.tab === "programs" && trainerPrograms().length) placeholder = pick(t("studio.programs.pick"));
      }
      const show = main ? "main" : "list";
      html.classList.toggle("ts-pushed", (show === "main" && !single) || bare);

      const tabs = ["clients", "programs", "backup"];
      const icons = { clients: "clients", programs: "program", backup: "backup" };
      const names = { clients: t("studio.nav.clients"), programs: t("studio.nav.programs"), backup: t("studio.nav.backup") };
      nav.setAttribute("aria-label", t("studio.name"));
      for (const close of doc.querySelectorAll("[data-sheet-close]")) close.setAttribute("aria-label", t("dialog.close"));
      nav.hidden = bare;
      nav.innerHTML = tabs.map((tab) => `<button type="button" data-tab="${tab}" class="${tab === S.tab ? "active" : ""}"${tab === S.tab ? ' aria-current="page"' : ""}><span class="nav__icon" data-i="${icons[tab]}"></span><span>${esc(names[tab])}</span></button>`).join("");
      const rail = `<aside class="ts-rail"><div class="ts-rail__brand"><img src="icons/icon-192.png" alt=""><b>${esc(t("studio.name"))}</b></div>
        ${tabs.map((tab) => `<button type="button" class="ts-rail__item${tab === S.tab ? " is-on" : ""}" data-tab="${tab}"${tab === S.tab ? ' aria-current="page"' : ""}><span class="nav__icon" data-i="${icons[tab]}"></span>${esc(names[tab])}</button>`).join("")}
        <p class="ts-rail__foot">${esc(t("studio.rail.local"))}</p></aside>`;
      const footHtml = foot ? `<div class="ts-foot-space"></div><div class="ts-foot${footRow ? " ts-foot--row" : ""}">${foot}</div>` : "";
      const focusKey = doc.activeElement?.dataset?.draft || doc.activeElement?.dataset?.load || (doc.activeElement?.dataset?.role === "search" ? "search" : null);
      // A redraw replaces every control: focus goes back to the same control, or to the page's heading, never to <body>.
      const focusedHere = host.contains(doc.activeElement) ? doc.activeElement : null;
      const focusSelector = focusedHere && !focusKey ? controlSelector(focusedHere) : null;
      const headingFocused = Boolean(focusedHere?.matches?.(PAGE_HEADINGS));
      host.innerHTML = `<div class="ts-shell${single ? " ts-shell--single" : ""}${bare ? " ts-shell--bare" : ""}" data-show="${show}" data-screen="${esc(screenName())}">${rail}
        <section class="ts-pane ts-list">${list}</section>
        <section class="ts-pane ts-main"><div class="ts-main__inner">${main || placeholder}${footHtml}</div></section></div>`;
      host.hidden = false;
      const slot = host.querySelector('[data-role="review-slot"]');
      if (slot) mountEditor(slot);
      else disposeEditor();
      const bar = host.querySelector(".ts-foot");
      host.style.setProperty("--ts-foot-h", bar ? `${bar.getBoundingClientRect().height}px` : "0px");
      if (focusKey) host.querySelector(`[data-draft="${focusKey}"],[data-load="${focusKey}"],[data-role="${focusKey}"]`)?.focus();
      else if (focusedHere && !(focusSelector && focusControl(focusSelector)) && (headingFocused || focusSelector)) focusPage();
      if (S.view?.name === "link" && S.view.mode === "scan") startCamera();
      else stopCamera();
      renderDialog();
      doc.documentElement.dataset.studioScreen = screenName();
    }

    function screenName() {
      if (S.stale) return "stale";
      if (S.view?.name === "browser") return "browser";
      if (S.first) return "first-run";
      if (S.tab !== "clients") return S.view && S.tab === "programs" ? `programs:${S.view.name}` : S.tab;
      if (S.lost && !S.view) return "clients-lost";
      if (!S.view) return "clients";
      if (S.page?.loading) return "loading";
      if (S.view.name === "client" && client(S.view.id) && updatesOf(S.view.id).length && S.reviews.get(S.view.id)?.ok) return S.page?.updated ? "review:updated" : "review";
      if (S.view.name === "update") return `update:${S.view.phase}`;
      if (S.view.name === "program" && review?.from === "adjust") return "adjust";
      return S.view.name === "handoff" ? `handoff:${S.view.phase}` : S.view.name === "link" ? `link:${S.view.mode}`
        : S.view.name === "open" ? `open:${S.view.phase}` : S.view.name;
    }

    /** A selector that finds this control again after a redraw: its data attributes (the action and the record it
     *  names). Null for a control that has none. */
    function controlSelector(node) {
      if (!node || node === doc.body || typeof node.getAttribute !== "function") return null;
      const escape = (value) => (win.CSS?.escape ? win.CSS.escape(value) : String(value).replace(/["\\]/g, "\\$&"));
      const attrs = [...node.attributes].filter((attr) => attr.name.startsWith("data-"));
      return attrs.length ? attrs.map((attr) => (attr.value === "" ? `[${attr.name}]` : `[${attr.name}="${escape(attr.value)}"]`)).join("") : null;
    }
    /** Focus the heading of what is on screen: the editor's, else the pushed page's or the list's title. */
    function focusPage() {
      const pane = host.querySelector(".ts-shell")?.dataset.show === "main" ? ".ts-main" : ".ts-list";
      const heading = host.querySelector("#entryHeading") || host.querySelector(`${pane} .page-title`) || host.querySelector(`${pane} h1, ${pane} h2`);
      if (!heading) return false;
      if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
      heading.focus({ preventScroll: true });
      return true;
    }
    /** After an action: when the page it drew took focus away (to <body>), focus the control that was used, found again
     *  on the new page, else the new page's heading. A dialog or sheet keeps the focus it set. */
    function restoreFocus() {
      if (S.refused || dialog.open || !doc.querySelector("#reviewSheet").hidden || !doc.querySelector("#studioPicker").hidden) return;
      const active = doc.activeElement;
      if (active && active !== doc.body && active.isConnected) return;
      if (!focusControl(S.opener)) focusPage();
    }
    /** Focus the control `selector` names, when the page still has it; true when it did. */
    function focusControl(selector) {
      if (!selector) return false;
      // The one on screen: a phone keeps the list in the page, hidden, behind a pushed page.
      const target = [...host.querySelectorAll(selector), ...doc.querySelectorAll(`body > :not(dialog) ${selector}`)]
        .find((node) => node.getClientRects().length > 0);
      if (!target) return false;
      target.focus({ preventScroll: true });
      return true;
    }
    // Where focus returns when a dialog or sheet closes: the control that opened it, found again after a redraw.
    let dialogOpener = null, pendingFocus = null;

    function renderDialog() {
      const d = S.stale ? { title: t("studio.stale.title"), body: t("studio.stale.body"), buttons: btn("cta", t("studio.stale.reload"), "reload"), modal: true } : S.dialog;
      if (!d) {
        if (dialog.open) {
          dialog.close();
          focusControl(dialogOpener);
        }
        dialogOpener = null;
        return;
      }
      if (!dialog.open) dialogOpener = (S.busy && S.opener) || controlSelector(doc.activeElement);
      dialog.classList.add("ts-dialog");
      dialog.dataset.kind = S.stale ? "stale" : d.kind;
      dialog.setAttribute("aria-label", d.title);
      dialog.querySelector(".importchoice__title").textContent = d.title;
      dialog.querySelector(".importchoice__body").textContent = d.body;
      dialog.querySelector(".btnrow").innerHTML = d.buttons;
      if (!dialog.open) dialog.showModal();
      dialog.scrollTop = 0;
    }

    /* ------------------------------------------------------------ navigation */

    function go(view, { tab } = {}) {
      if (tab) S.tab = tab;
      S.view = view;
      S.invalid = null;
      if (view?.name === "client") {
        const latest = updatesOf(view.id)[0];
        if (latest) S.seen.set(view.id, latest.id);
      }
      render();
      win.scrollTo?.(0, 0);
    }
    const reset = (...keys) => { for (const key of keys) delete drafts[key]; };

    /** Every command's result passes here: a stale tab stops; anything else returns the result. */
    function settle(result) {
      if (result && result.ok === false && result.code === "stale") {
        S.stale = true;
        render();
      } else if (result && result.ok) {
        announce();
      } else if (result && result.code === "storage-full") {
        toast(t("toast.storage_full"));
      }
      return result;
    }

    let channel = null;
    try { channel = typeof win.BroadcastChannel === "function" ? new win.BroadcastChannel(CHANNEL) : null; } catch { channel = null; }
    const announce = () => { try { channel?.postMessage("changed"); } catch { /* another tab finds out on its next write */ } };
    if (channel) channel.onmessage = () => { if (!S.stale) { S.stale = true; render(); } };

    /* ------------------------------------------------------------ actions */

    /** A sessions link opened straight into the site: take the key out of the address bar, then open it. On a first
     *  run or after lost data it waits in the address until the device has a list (Start, an empty list or an import). */
    function openAddressLink() {
      if (S.first || S.lost) return;
      const link = win.location.hash && Contract.parseLocator(win.location.hash) ? win.location.href : null;
      if (!link) return;
      try { win.history.replaceState(null, "", win.location.pathname + win.location.search); } catch { /* the address keeps the link */ }
      openLink(link);
    }

    async function start() {
      const name = (drafts.trainerName || "").trim();
      const registration = (drafts.trainerReg || "").trim();
      if (name) {
        const saved = settle(await studio.setTrainer({ displayName: name, ...(registration ? { registration } : {}) }));
        if (!saved.ok) return;
      }
      reset("trainerName", "trainerReg");
      S.first = false;
      studio.requestPersistence().catch(() => {});
      go(null, { tab: "clients" });
      openAddressLink();
    }

    async function continueAdd() {
      const name = (drafts.clientName || "").trim();
      const programId = drafts.program ?? trainerPrograms()[0]?.id ?? null;
      if (!name || !programId) return;
      const added = settle(await studio.addClient({ name, askBackup: true }));
      if (!added.ok) return;
      const assigned = settle(await studio.assignProgram({ clientId: added.id, programId }));
      reset("clientName", "program", "loads", "message");
      if (!assigned.ok) { if (assigned.code !== "stale") go({ name: "client", id: added.id }); return; }
      go({ name: "loads", id: added.id, from: "add" });
    }

    async function continueChoose(confirmed = false) {
      const c = client(S.view.id);
      const programId = drafts.program ?? programOf(c)?.sourceProgramId ?? trainerPrograms()[0]?.id ?? null;
      if (!programId) return;
      if (!confirmed) {
        const preview = studio.previewAssignProgram({ clientId: c.id, programId });
        if (preview.ok && preview.requiresConfirm) {
          const copy = programOf(c);
          const other = ws().programs[programId];
          const changes = directChanges(copy);
          const one = changes.length === 1;
          S.dialog = { kind: "replace", title: t("studio.replace.title", { name: first(c.name) }),
            body: t(one ? "studio.replace.body.one" : "studio.replace.body.other", { name: first(c.name), program: copy.name, other: other.name,
              n: changes.length, change: changes[0], changes: changes.join("\n") }),
            buttons: `<button type="button" class="btn btn--danger" data-act="replace-confirm">${esc(t(one ? "studio.replace.confirm.one" : "studio.replace.confirm.other"))}</button>${btn("steel", t("dialog.import.cancel"), "dialog-cancel")}` };
          render();
          return;
        }
      }
      const assigned = settle(await studio.assignProgram({ clientId: c.id, programId, confirmDiscard: confirmed }));
      S.dialog = null;
      if (!assigned.ok) { render(); return; }
      reset("program", "loads");
      go({ name: "loads", id: c.id });
    }

    /** The first change the trainer made only for this client: a slot whose exercise differs from the program it came from, or one added. */
    /** Every exercise in the client's copy that differs from the trainer's program (swapped, added, removed, or
     *  changed in sets, reps or rest), one line each, named as the screens name days and exercises. Only a change
     *  to the program as a whole, with every exercise as it was, is named by the program. */
    function directChanges(copy) {
      const source = copy.sourceProgramId ? ws().programs[copy.sourceProgramId] : null;
      const back = Object.fromEntries(Object.entries(copy.slotMap || {}).map(([from, to]) => [to, from]));
      const sourceSlots = new Map(source ? trainingDays(source.definition).flatMap((day) => slotsOf(day)).map((slot) => [slot.id, slot]) : []);
      const sorted = (value) => (Array.isArray(value) ? value.map(sorted) : value && typeof value === "object"
        ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted(value[key])])) : value);
      const content = (slot) => JSON.stringify(sorted({ ...slot, id: null }));
      const line = (program, day, slot) => `${dayName(day, program.definition)} · ${exerciseName(program, slot.exerciseId)}`;
      const changes = [], kept = new Set();
      for (const day of trainingDays(copy.definition)) {
        for (const slot of slotsOf(day)) {
          const was = sourceSlots.get(back[slot.id]);
          if (was) kept.add(was.id);
          if (!was || content(was) !== content(slot)) changes.push(line(copy, day, slot));
        }
      }
      // An exercise the copy had from the trainer's program and no longer has.
      if (source) {
        for (const day of trainingDays(source.definition)) {
          for (const slot of slotsOf(day)) if (copy.slotMap?.[slot.id] && !kept.has(slot.id)) changes.push(line(source, day, slot));
        }
      }
      return changes.length ? changes : [copy.name];
    }

    async function saveRename() {
      const c = client(S.view.id);
      const name = (drafts.renameName ?? c.name).trim();
      if (!name) return;
      const saved = settle(await studio.editClient({ id: c.id, name }));
      if (!saved.ok) return;
      reset("renameName");
      go({ name: "client", id: c.id });
    }

    async function saveTrainer() {
      const name = (drafts.trainerName ?? ws()?.meta?.trainer?.displayName ?? "").trim();
      const registration = (drafts.trainerReg ?? ws()?.meta?.trainer?.registration ?? "").trim();
      if (!name) return;
      const saved = settle(await studio.setTrainer({ displayName: name, ...(registration ? { registration } : {}) }));
      if (!saved.ok) return;
      reset("trainerName", "trainerReg");
      go(null);
    }

    /** Starting loads in kilograms; an empty field is a load the client finds in the first session. */
    function readLoads(c) {
      const program = programOf(c);
      const invalid = new Set();
      const loads = [];
      for (const day of trainingDays(program.definition)) {
        for (const slot of slotsOf(day)) {
          const raw = String(drafts.loads?.[slot.id] ?? "").trim();
          if (!raw) continue;
          const kg = Number(raw.replace(",", "."));
          if (!LOAD_RE.test(raw) || !(kg > 0) || kg > 1000) invalid.add(slot.id);
          else loads.push({ slotId: slot.id, openingKg: kg });
        }
      }
      return { invalid, loads };
    }

    async function createLink() {
      const c = client(S.view.id);
      const { invalid, loads } = readLoads(c);
      if (invalid.size) { S.invalid = invalid; render(); host.querySelector('[aria-invalid="true"]')?.focus(); return; }
      const saved = settle(await studio.setStartingLoads({ clientId: c.id, startingLoads: loads }));
      if (!saved.ok) return;
      const message = (drafts.message || "").trim();
      await send(c.id, message);
    }

    async function openUpdateLink(id, message = "") {
      const view = S.view;
      const c = client(id);
      const data = reviewOf(id) ?? await loadReview(id);
      if (S.view !== view || S.stale) return;
      if (!data.ok) { render(); return; }
      if (!await reconcileCopy(c, data) || S.view !== view || S.stale) return;
      reset("updateMessage");
      if (message) drafts.updateMessage = message;
      go({ name: "update", id, phase: "message", allowUnchanged: true });
    }

    async function send(clientId, message) {
      if (updatesOf(clientId).length) return openUpdateLink(clientId, message);
      S.view = { name: "handoff", id: clientId, phase: "preparing", message };
      render();
      const sent = await studio.sendHandoff({ clientId, message });
      if (S.view?.name !== "handoff" || S.view.id !== clientId) return;
      if (sent.ok) {
        if (sent.recorded === false && sent.recordCode === "stale") settle(sent.recordCode && { ok: false, code: "stale" });
        else announce();
        S.links.set(clientId, { link: sent.link, expiresAt: sent.expiresAt, kind: "program" });
        reset("loads", "message");
        S.view = { name: "handoff", id: clientId, phase: "ready", link: sent.link, expiresAt: sent.expiresAt };
        render();
        return;
      }
      if (sent.code === "stale") { settle(sent); return; }
      // ADR 0026: when the relay cannot take the record, the setup link (or the program file) carries the program.
      const fallback = await setupLink(client(clientId));
      S.view = fallback.ok ? { name: "handoff", id: clientId, phase: "fits", link: fallback.link, message }
        : { name: "handoff", id: clientId, phase: "file", message };
      render();
    }

    /** Send the client's adjusted copy as an update. No setup link stands in for it: ADR 0007 never applies one over
     *  an existing program (decision 15), so the relay unavailable means Try again, with the changes and message kept. */
    async function sendUpdate(clientId) {
      S.view = { name: "update", id: clientId, phase: "preparing" };
      render();
      const sent = await studio.sendHandoff({ clientId, message: client(clientId)?.updateMessage || "" });
      if (S.view?.name !== "update" || S.view.id !== clientId) return;
      if (sent.ok) {
        if (sent.recorded === false && sent.recordCode === "stale") settle({ ok: false, code: "stale" });
        else announce();
        S.links.set(clientId, { link: sent.link, expiresAt: sent.expiresAt, kind: "update" });
        S.clientChanged.delete(clientId);
        S.view = { name: "update", id: clientId, phase: "ready", link: sent.link, expiresAt: sent.expiresAt };
        render();
        return;
      }
      if (sent.code === "stale") { settle(sent); return; }
      S.view = { name: "update", id: clientId, phase: "unavailable" };
      render();
    }

    async function setupLink(c) {
      const program = programOf(c);
      const Setup = win.RepForgeSharedSetup;
      if (!program || !Setup?.encode) return { ok: false };
      try {
        const encoded = await Setup.encode({ kind: Setup.KIND, version: Setup.VERSION,
          program: { name: program.name, definition: program.definition, ...(program.customExercises.length ? { customExercises: program.customExercises } : {}) },
          settings: program.settings, language: program.language },
        // The generator lets a generated program travel as its recipe, as the app's own setup links do.
        { ...setupOptions, generateProgram: win.RepForgeProgramCompiler?.generateProgram, generatorVersion: win.RepForgeProgramCompiler?.GENERATOR_VERSION });
        if (!encoded.ok) return { ok: false };
        const base = win.TauriferStudioService.APP_ORIGIN;
        return { ok: true, link: `${base}index.html#setup=${encoded.value}` };
      } catch {
        return { ok: false };
      }
    }

    function programFile(c) {
      const program = programOf(c);
      const day = now().toISOString().slice(0, 10);
      const slug = program.name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "").slice(0, 40);
      return { name: `taurifer_program_${slug ? `${slug}_` : ""}${day}.json`,
        text: JSON.stringify({ kind: PROGRAM_FILE_KIND, version: PROGRAM_FILE_VERSION, name: program.name, definition: program.definition, customExercises: program.customExercises }) };
    }

    function download(text, name) {
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      const anchor = doc.createElement("a");
      anchor.href = url;
      anchor.download = name;
      anchor.rel = "noopener";
      doc.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    async function shareFile(file) {
      try {
        const blob = new win.File([file.text], file.name, { type: "application/json" });
        if (win.navigator.canShare?.({ files: [blob] })) { await win.navigator.share({ files: [blob] }); return; }
      } catch (error) {
        if (error?.name === "AbortError") return;
      }
      download(file.text, file.name);
    }

    async function copyLink() {
      const link = S.view?.link;
      if (!link) return;
      try { await win.navigator.clipboard.writeText(link); }
      catch { selectLink(); return; }
      toast(t("draft.recovery.copied"));
    }

    function selectLink() {
      const node = host.querySelector('[data-role="link"]');
      if (!node) return;
      const range = doc.createRange();
      range.selectNodeContents(node);
      const selection = win.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }

    async function shareLink() {
      const link = S.view?.link;
      if (!link) return;
      if (typeof win.navigator.share === "function") {
        try { await win.navigator.share({ url: link }); return; }
        catch (error) { if (error?.name === "AbortError") return; }
      }
      await copyLink();
    }

    async function exportBackup() {
      const exported = await studio.exportBackup();
      if (!exported.ok) { settle(exported); return; }
      download(exported.text, `taurifer_studio_backup_${exported.exportedAt.slice(0, 10)}.json`);
      // An out-of-date tab still gets the file, but nothing was recorded: say so the way any refused write does.
      if (!exported.recorded) { settle({ ok: false, code: exported.recordCode }); render(); return; }
      announce();
      render();
    }

    let importText = null;
    async function chooseImport(file) {
      const text = await file.text();
      const checked = Backup.importBackup(text, setupOptions);
      if (!checked.ok) { toast(t("studio.backup.invalid")); return; }
      importText = text;
      const snapshot = checked.snapshot;
      const theirs = Object.values(snapshot.clients || {}).length;
      const theirPrograms = Object.values(snapshot.programs || {}).filter((program) => program.clientId === null).length;
      S.dialog = { kind: "import", title: t("dialog.import.title"),
        body: importBody({ date: dateLong(checked.exportedAt), n: theirs, p: theirPrograms, m: clients().length, q: trainerPrograms().length }),
        buttons: `<button type="button" class="btn btn--danger" data-act="import-replace">${esc(t("dialog.import.replace_all"))}</button>${studio.isEmpty ? "" : btn("steel", t("studio.backup.export_first"), "export")}${btn("steel", t("dialog.import.cancel"), "dialog-cancel")}` };
      render();
    }

    /** What importing replaces: the backup's and this device's counts. When this device holds received sessions, its
     *  line counts them too (owner, 2026-11-29), so a replace never wipes them unsaid; with none, that part drops. */
    function importBody(vars) {
      const sessions = new Set(Object.values(ws()?.updates || {}).flatMap((update) => update.sessionIds)).size;
      const body = counted("studio.backup.import_body", null, vars);
      if (!sessions) return body;
      const lines = body.split("\n");
      lines[1] = counted("studio.backup.import_device_sessions", null, { m: vars.m, q: vars.q, s: sessions });
      return lines.join("\n");
    }

    async function replaceAll() {
      if (importText === null) return;
      const imported = await studio.importBackup(importText);
      importText = null;
      S.dialog = null;
      if (!imported.ok) { if (settle(imported).code !== "stale" && imported.code !== "storage-full") toast(t("studio.backup.invalid")); render(); return; }
      announce();
      S.first = false;
      S.lost = false;
      S.view = null;
      S.tab = "clients";
      render();
      openAddressLink();
    }

    function chooseDialog(kind) {
      const options = kind === "language"
        ? [["en", "English"], ["pt", "Português"]]
        : ["system", "light", "dark"].map((value) => [value, t(`settings.appearance.${value}`)]);
      const currentValue = kind === "language" ? S.lang : S.theme;
      S.dialog = { kind, title: t(kind === "language" ? "settings.language" : "settings.appearance"), body: "",
        buttons: options.map(([value, name]) => `<button type="button" class="btn ${value === currentValue ? "btn--cta btn--noarrow" : "btn--steel"}" data-act="set-${kind}" data-value="${value}" aria-pressed="${value === currentValue}">${esc(name)}</button>`).join("")
          + btn("steel", t("dialog.import.cancel"), "dialog-cancel") };
      render();
    }

    function parseLink(text) {
      const trimmed = String(text || "").trim();
      let url;
      try { url = new URL(trimmed); } catch { return null; }
      if (url.origin !== win.location.origin && url.origin !== "https://studio.taurifer.com") return null;
      return Contract.parseLocator(url.hash) ? trimmed : null;
    }

    /** Open a sessions link: download, decrypt, validate and save it, then say what it carried and whose it is. */
    async function openLink(link) {
      reset("pasted");
      S.tab = "clients";
      S.view = { name: "open", phase: "opening", link };
      render();
      const received = settle(await studio.receiveUpdate(link));
      if (S.view?.name !== "open" || S.view.link !== link) return;
      if (!received.ok) {
        if (received.code === "stale") return;
        S.view = { name: "open", phase: OPEN_FAILURES[received.code] || "incomplete", link, expiresAt: received.expiresAt };
        render();
        return;
      }
      if (received.programName) S.updateNames.set(received.id, received.programName);
      const update = ws().updates[received.id];
      const phase = received.duplicate ? "already" : update.clientId ? "matched" : "unknown";
      S.view = { name: "open", phase, updateId: received.id, id: update.clientId, expiresAt: received.expiresAt };
      if (update.clientId && !received.duplicate) S.fresh.add(received.id);
      render();
    }

    function openPage() {
      const v = S.view;
      const back = head(t("studio.back.clients"), "back", v.phase === "opening" ? t("studio.open.opening") : "");
      if (v.phase === "opening") return { main: `${head(t("studio.back.clients"), "back", t("studio.open.opening"))}<p class="ts-busy ts-caption" role="status">${esc(t("studio.open.opening_note"))}</p>` };
      const failure = (kind, sub, hint, action = "", actionAct = "") => ({
        main: `${head(t("studio.back.clients"), "back", t(`studio.open.${kind}.title`))}<p class="ts-strong">${esc(sub)}</p>${caption(hint)}
          <div class="ts-actions">${action ? btn("cta", action, actionAct) : ""}${btn("steel", t("studio.open.to_clients"), "back")}</div>` });
      if (v.phase === "expired") return failure("expired", t("studio.open.expired.sub"), t("studio.open.expired.hint"));
      if (v.phase === "newer") return failure("newer", t("studio.open.newer.sub"), t("studio.open.newer.hint"), t("studio.open.reload"), "reload");
      if (v.phase === "incomplete") return failure("incomplete", t("relay.open.incomplete.sub"), t("relay.open.incomplete.hint"));
      if (v.phase === "unavailable") return failure("unavailable", t("studio.open.unavailable.sub"), t("relay.open.unavailable.hint"), t("relay.retry"), "open-retry");
      if (v.phase === "full") return failure("full", t("studio.open.full.sub"), v.expiresAt ? t("studio.open.full.hint", { date: dateLong(v.expiresAt) }) : "", t("relay.retry"), "open-retry");
      const update = ws().updates[v.updateId];
      if (!update) return null;
      const c = client(update.clientId);
      if (v.phase === "already" && c && !v.moving) {
        return { main: `${head(t("studio.back.clients"), "back", t("studio.open.matched.title", { name: c.name }))}
          ${status(counted("studio.open.already.body", update.sessionIds.length, { n: update.sessionIds.length, name: first(c.name) }), caption(updateSummary(update)))}`,
        foot: btn("cta", t("studio.open.review"), "open-review") };
      }
      if (c && !v.moving) {
        return {
          main: `${head(t("studio.back.clients"), "back", t("studio.open.matched.title", { name: c.name }))}
            ${status(updateSummary(update), caption(t("studio.open.matched.body", { name: first(c.name) })))}
            ${v.expiresAt ? caption(t("studio.open.save_note", { date: dateLong(v.expiresAt) }), "ts-gap") : ""}`,
          foot: btn("cta", t("studio.open.review"), "open-review") + textLink(t("studio.open.move", { name: first(c.name) }), "open-move", "text-link--center"),
        };
      }
      // Whose sessions are these: held as unassigned until the trainer chooses; never a client created by itself.
      // Moving sessions that matched a client offers every other client; they stay with that client until then.
      const moving = Boolean(v.moving);
      const chosen = drafts.assignTo ?? null;
      const choices = [[NEW_CLIENT, t("studio.open.unknown.new"), ""], ...clients().filter((other) => other.id !== update.clientId)
        .map((other) => [other.id, other.name, programOf(other)?.name || ""])];
      const chosenName = chosen && chosen !== NEW_CLIENT ? first(client(chosen)?.name) : "";
      void back;
      return {
        main: `${head(t("studio.back.clients"), "back", t("studio.open.unknown.title"))}
          <p class="ts-strong">${esc(updateSummary(update))}</p>${moving ? "" : caption(t("studio.open.unknown.body")) + caption(t("studio.open.unknown.hint"))}
          <section class="ts-sec">${label(t("studio.open.unknown.choose"))}<div class="ts-rows" role="radiogroup" aria-label="${esc(t("studio.open.unknown.choose"))}">
            ${choices.map(([value, title, sub]) => `<button type="button" role="radio" aria-checked="${value === chosen}" class="listrow ts-row ts-choice" data-act="pick-assign" data-value="${esc(value)}"><div class="listrow__main"><div class="listrow__title">${esc(title)}</div>${sub ? `<div class="listrow__sub">${esc(sub)}</div>` : ""}</div><span class="ts-radio${value === chosen ? " is-on" : ""}" aria-hidden="true"></span></button>`).join("")}
            </div>${moving ? "" : caption(t("studio.open.unknown.held"), "ts-gap")}</section>`,
        foot: (chosen === NEW_CLIENT ? btn("cta", t("studio.add.next"), "assign-save") : btn("cta", chosenName ? t("studio.open.save", { name: chosenName }) : t("studio.open.unknown.choose"), "assign-save", chosen ? "" : "disabled"))
          + (moving ? "" : textLink(t("studio.open.later"), "back", "text-link--center")),
      };
    }

    /** A new program: from scratch, or started from one of the trainer's programs, which stays as it is. */
    function newStartPage() {
      const v = S.view;
      const back = v.from === "programs" ? [t("studio.programs.title"), "back"]
        : v.from === "add" ? [t("studio.back.client", { name: t("studio.clients.add") }), "new-back"]
          : [t("studio.back.client", { name: first(client(v.fromId)?.name) }), "new-back"];
      return {
        main: `${head(back[0], back[1], t(v.from === "programs" ? "studio.programs.new" : "studio.add.build"))}
          <div class="ts-rows">${row(t("setup.shared.create"), "", "new-empty")}</div>
          <section class="ts-sec">${label(t("studio.new.from_label"))}<div class="ts-rows">
            ${trainerPrograms().map((program) => row(program.name, programMeta(program), "new-from", { attrs: `data-id="${esc(program.id)}"` })).join("")}</div>
            ${caption(t("studio.new.copy_note"), "ts-gap")}</section>`,
      };
    }

    /** A new client for sessions no client on this device matched: the name, then the sessions are saved to them. */
    function assignNewPage() {
      return {
        main: `${head(t("studio.back.client", { name: t("studio.open.unknown.title") }), "assign-back", t("studio.clients.add"))}
          ${field(t("studio.add.name"), "clientName", drafts.clientName ?? "", { max: 80 })}${caption(t("studio.add.name_note"), "ts-gap")}`,
        foot: btn("cta", t("studio.client.save"), "assign-new-save"),
      };
    }

    async function assignTo(clientId) {
      const updateId = S.view.updateId;
      const assigned = settle(await studio.assignUpdate({ id: updateId, clientId }));
      if (!assigned.ok) return;
      reset("assignTo", "clientName");
      S.fresh.add(updateId);
      go({ name: "client", id: clientId });
    }

    /* ------------------------------------------------------------ the program editor (program-review.js) */

    // Slice 5 reuses the app's review editor, which edits a ProgramDefinition directly (judge, 2026-11-29).
    let review = null, reviewHost = null, reviewMount = null, sheetClose = null, pending = null;

    function emptyDefinition() {
      const days = Array.from({ length: 7 }, (_, index) => ({ id: `manual-day-${index + 1}`,
        name: index === 0 ? "Day 1" : `${t("rest.inline.label")} ${index + 1}`, kind: index === 0 ? "training" : "rest", order: index + 1, slots: [] }));
      return { schemaVersion: 2, generatorVersion: "manual@1", request: {}, days, cycles: 7, deloadCycles: [], provenance: { source: "manual", policyVersion: "manual@1" } };
    }

    function openEditor({ programId = null, from = null, fromId = null, template = null }) {
      const program = programId ? ws().programs[programId] : template;
      const definition = program ? structuredClone(program.definition) : emptyDefinition();
      review = {
        programId, clientId: program?.clientId ?? null, from, fromId, identity: {}, view: { tab: null, reorder: null },
        baseline: structuredClone(definition), definition, edits: [],
        name: programId ? program.name : (program ? program.name : t("untitled_program")),
        customExercises: structuredClone(program?.customExercises || []),
        settings: structuredClone(program?.settings || { ...NEW_PROGRAM_SETTINGS, lang: S.lang }),
        language: program?.language || S.lang,
        savedAt: program?.updatedAt ?? null,
      };
      disposeEditor();
      go({ name: "program", id: programId }, { tab: from === "programs" ? "programs" : "clients" });
    }

    function editorPage() {
      if (!review) return null;
      const owner = review.clientId ? client(review.clientId) : null;
      const backAct = review.from === "client" || review.from === "add" || review.from === "adjust" ? "editor-back" : "back";
      const back = (review.from === "client" || review.from === "adjust") && owner ? t("studio.back.client", { name: first(owner.name) })
        : review.from === "add" ? t("studio.back.client", { name: t("studio.clients.add") }) : t("studio.programs.title");
      // The editor draws the program's name and facts itself; the site adds whose copy it is.
      return { main: `<div class="ts-bar"><button type="button" class="back-link" data-act="${backAct}">${esc(back)}</button></div>
        ${owner ? `<p class="ts-edfor">${esc(t("studio.editor.for", { name: owner.name }))}</p>` : ""}
        ${review.from === "adjust" && owner ? clientChangedNotice(owner) : ""}<div data-role="review-slot"></div>`,
      // Adjusting from a client's review: Done shows what changed and leads to the update (slice 6).
      ...(review.from === "adjust" ? { foot: btn("cta", t("dialog.done"), "adjust-done") } : {}) };
    }

    const sheetParts = () => ({ el: doc.querySelector("#reviewSheet"), title: doc.querySelector("#reviewSheetTitle"), body: doc.querySelector("#reviewSheetBody"), foot: doc.querySelector("#reviewSheetFoot") });
    const sheetOpeners = new Map();
    function openSheetEl(el, scrim, onEscape) {
      if (el.hidden) sheetOpeners.set(el, controlSelector(doc.activeElement));
      el.hidden = false;
      el.classList.remove("hidden");
      scrim.classList.remove("hidden");
      doc.body.classList.add("is-sheet-open");
      el.onkeydown = (event) => { if (event.key === "Escape") { event.preventDefault(); onEscape(); } };
      scrim.onclick = onEscape;
      el.querySelector("[data-sheet-close]").onclick = onEscape;
      win.requestAnimationFrame(() => { el.classList.add("is-open"); scrim.classList.add("is-open"); el.focus({ preventScroll: true }); });
    }
    function closeSheetEl(el, scrim) {
      if (el.hidden) return Promise.resolve(false);
      el.classList.remove("is-open");
      scrim.classList.remove("is-open");
      return new Promise((resolve) => setTimeout(() => {
        el.hidden = true;
        el.classList.add("hidden");
        scrim.classList.add("hidden");
        if (doc.querySelector("#reviewSheet").hidden && doc.querySelector("#studioPicker").hidden) doc.body.classList.remove("is-sheet-open");
        // Back to the control that opened the sheet; when the editor redraws next, it is found again there.
        const opener = sheetOpeners.get(el);
        sheetOpeners.delete(el);
        if (opener && doc.querySelector("#reviewSheet").hidden && doc.querySelector("#studioPicker").hidden) { focusControl(opener); pendingFocus = opener; }
        resolve(true);
      }, 280));
    }
    const closeReviewSheet = () => { const onClose = sheetClose; sheetClose = null; onClose?.(); return closeSheetEl(doc.querySelector("#reviewSheet"), doc.querySelector("#reviewSheetScrim")); };

    /** The app's picker is part of app.js; the site lists the catalogue the editor accepts, searchable by name. */
    function pickExercise({ mode, day, accept }) {
      return new Promise((resolve) => {
        const sheet = doc.querySelector("#studioPicker"), scrim = doc.querySelector("#studioPickerScrim");
        const search = doc.querySelector("#studioPickerSearch"), list = doc.querySelector("#studioPickerList");
        let settled = false;
        const finish = (id) => { if (settled) return; settled = true; closeSheetEl(sheet, scrim).then(() => resolve(id)); };
        doc.querySelector("#studioPickerTitle").textContent = mode === "replace" ? t("picker.title_change") : t("picker.add_to", { day: dayName(day, review.definition) });
        search.value = "";
        search.placeholder = t("picker.search_placeholder");
        search.setAttribute("aria-label", t("picker.search_aria"));
        const entries = [...library.values()].filter((entry) => { try { return accept(entry.id); } catch { return false; } })
          .map((entry) => ({ id: entry.id, name: S.lang === "pt" && entry.namePt ? entry.namePt : entry.name, other: [entry.name, entry.namePt, ...(entry.aliases || [])].join(" ") }))
          .sort((a, b) => a.name.localeCompare(b.name, locale()));
        const fold = (value) => String(value).toLocaleLowerCase(locale()).normalize("NFD").replace(/\p{M}/gu, "");
        const draw = () => {
          const query = fold(search.value.trim());
          const shown = (query ? entries.filter((entry) => fold(`${entry.name} ${entry.other}`).includes(query)) : entries).slice(0, 80);
          list.innerHTML = shown.map((entry) => `<button type="button" class="listrow ts-row" data-pick="${esc(entry.id)}"><div class="listrow__main"><div class="listrow__title">${esc(entry.name)}</div></div></button>`).join("");
        };
        search.oninput = draw;
        list.onclick = (event) => { const node = event.target.closest("[data-pick]"); if (node) finish(node.dataset.pick); };
        draw();
        openSheetEl(sheet, scrim, () => finish(null));
      });
    }

    function confirmChoice({ title, body, go: goLabel, keep }) {
      return new Promise((resolve) => {
        pending?.(false);
        pending = resolve;
        S.dialog = { kind: "editor-confirm", title, body: body || "",
          buttons: `<button type="button" class="btn btn--danger" data-act="confirm-go">${esc(goLabel)}</button>${btn("steel", keep, "confirm-keep")}` };
        renderDialog();
      });
    }
    function settleConfirm(value) {
      const resolve = pending;
      pending = null;
      S.dialog = null;
      renderDialog();
      resolve?.(value);
    }

    async function commitReview({ definition, edits, name }) {
      if (!review) return { ok: false };
      const nextName = name ?? review.name;
      const saved = settle(await studio.saveProgram({ id: review.programId || undefined, name: nextName, definition,
        customExercises: review.customExercises, settings: review.settings, language: review.language }));
      if (!saved.ok) {
        // A new program is not stored until it is a valid program (for example, before its first exercise).
        if (!review.programId && saved.code === "invalid-program") { Object.assign(review, { definition, edits, name: nextName }); return { ok: true }; }
        if (saved.code !== "stale" && saved.code !== "storage-full") toast(t("toast.program_save_failed"));
        return { ok: false };
      }
      if (!review.programId) review.programId = saved.id;
      Object.assign(review, { definition, edits, name: nextName, savedAt: ws().programs[review.programId]?.updatedAt ?? null });
      S.view = { ...S.view, id: review.programId };
      refreshAround();
      return { ok: true };
    }

    /** The list and the head beside the editor follow its saves without redrawing the editor itself. */
    function refreshAround() {
      const list = host.querySelector(".ts-list");
      if (list && S.tab === "programs") list.innerHTML = programList();
    }

    function mountEditor(slot) {
      if (reviewHost && reviewMount) { slot.replaceWith(reviewHost); return; }
      const Review = win.RepForgeProgramReview;
      reviewHost = doc.createElement("div");
      reviewHost.className = "entry__adjust";
      slot.replaceWith(reviewHost);
      const ctx = () => ({ compiler: win.RepForgeProgramCompiler, catalog: setupOptions.catalogSnapshot, metrics: win.RepForgeExerciseMetrics,
        customDefinitions: review?.customExercises || [], dayName });
      reviewMount = Review.mountProgramReview(reviewHost, {
        view: review.view,
        queueKey: () => review,
        candidate: () => review?.identity ?? null,
        read: () => ({ baseline: review.baseline, definition: review.definition, edits: review.edits, name: review.name, answers: {}, offers: [],
          sessionMinutes: null, ctx: ctx() }),
        commit: commitReview,
        // "Taurifer recommendation" names the app's generated program; on the site the program is the trainer's own.
        t: (key, vars) => (key === "entry.review.source" ? "" : t(key, vars)), esc,
        exerciseName: (id) => exerciseName(review, id),
        tile: () => "",
        defaultRestSeconds: () => review?.settings?.restSec ?? NEW_PROGRAM_SETTINGS.restSec,
        muscleName: () => "",
        dayName,
        nums: esc,
        exerciseWord: (n) => t(n === 1 ? "plural.exercise.one" : "plural.exercise.other"),
        exerciseCount: (n) => t("entry.preview.exercises", { n, exercise: t(n === 1 ? "plural.exercise.one" : "plural.exercise.other") }),
        sheet: sheetParts,
        openSheet: ({ onClose } = {}) => { sheetClose = onClose || null; const parts = sheetParts(); if (parts.el.hidden) openSheetEl(parts.el, doc.querySelector("#reviewSheetScrim"), () => closeReviewSheet()); },
        closeSheet: closeReviewSheet,
        pickExercise,
        confirm: confirmChoice,
        announce: (message) => toast(message),
        swallowClick: () => {},
        reducedMotion: () => media("(prefers-reduced-motion: reduce)").matches,
        motion: {
          revealToast: (node) => reviewHost.before(node),
        },
        changed: () => {
          // A redraw after a sheet closed replaced the control focus went back to: focus its new copy.
          if (pendingFocus && (!doc.activeElement || doc.activeElement === doc.body)) focusControl(pendingFocus);
          pendingFocus = null;
          decorateEditor();
        },
      });
      decorateEditor();
    }

    /* The site's additions to the editor while adjusting (slice 6): the client's latest note under the exercise it is
       about, and "Swapped" with the old name struck where this copy now differs from what the client trained with. */
    let noteSlot = null;
    function adjustNotes() {
      if (review?.from !== "adjust") return null;
      const data = S.reviews.get(review.clientId);
      if (!data?.ok) return null;
      const notes = ReviewData.latestNoteBySlot(data.review);
      const owner = client(review.clientId);
      const diff = data.program && Transition?.diffProgramDefinitions ? Transition.diffProgramDefinitions(data.program.definition, review.definition) : null;
      const swaps = new Map((diff?.ok ? diff.changes : []).filter((change) => change.kind === "swapped").map((change) => [change.slotId, change]));
      return { notes, swaps, name: first(owner?.name), before: data.program };
    }
    const noteHtml = (info, note) => `<div class="ts-ednote" data-role="client-note"><p class="ts-ednote__label">${esc(t("studio.adjust.note_label", { name: info.name, date: dayLong(note.date) }))}</p><p class="ts-ednote__text">${esc(note.text)}</p></div>`;
    function decorateEditor() {
      if (!reviewHost) return;
      for (const node of reviewHost.querySelectorAll(".ts-ednote,.ts-edtag")) node.remove();
      const info = adjustNotes();
      if (!info) return;
      for (const rowNode of reviewHost.querySelectorAll("[data-review-slot]")) {
        const slotId = rowNode.dataset.reviewSlot;
        const swap = info.swaps.get(slotId);
        if (swap) rowNode.insertAdjacentHTML("afterend", `<p class="ts-edtag" data-role="swapped"><b>${esc(t("relay.update.tag.swapped"))}</b><s>${esc(exerciseName(info.before, swap.previousExerciseId))}</s></p>`);
        const note = info.notes.get(slotId);
        if (note) rowNode.insertAdjacentHTML("afterend", noteHtml(info, note));
      }
      decorateSheet();
    }
    /** The editor's own exercise sheet, with the client's note at its top. */
    function decorateSheet() {
      const body = doc.querySelector("#reviewSheetBody");
      if (!body || !body.querySelector(".review-sheet__head") || body.querySelector(".ts-ednote")) return;
      const info = adjustNotes();
      const note = info && noteSlot ? info.notes.get(noteSlot) : null;
      if (note) body.insertAdjacentHTML("afterbegin", noteHtml(info, note));
    }
    new win.MutationObserver(() => { if (review?.from === "adjust") decorateSheet(); }).observe(doc.querySelector("#reviewSheetBody"), { childList: true });
    const rememberSlot = (event) => { const rowNode = event.target.closest?.("[data-review-slot]"); if (rowNode) noteSlot = rowNode.dataset.reviewSlot; };
    doc.addEventListener("click", rememberSlot, true);
    doc.addEventListener("keydown", rememberSlot, true);

    function disposeEditor() {
      if (reviewMount) { try { reviewMount.dispose(); } catch { /* the host is gone */ } }
      reviewMount = null;
      reviewHost = null;
    }

    /* ------------------------------------------------------------ camera */

    let stream = null, timer = 0, decoder = null;
    async function loadDecoder() {
      if (typeof win.BarcodeDetector === "function") {
        try {
          const detector = new win.BarcodeDetector({ formats: ["qr_code"] });
          return async (video) => (await detector.detect(video))[0]?.rawValue ?? null;
        } catch { /* fall through to the vendored decoder */ }
      }
      if (typeof win.jsQR !== "function" && win.TauriferStudioAssets?.decoder) {
        await new Promise((resolve) => {
          const script = doc.createElement("script");
          script.src = win.TauriferStudioAssets.decoder;
          script.onload = resolve;
          script.onerror = resolve;
          doc.head.append(script);
        });
      }
      if (typeof win.jsQR !== "function") return null;
      const canvas = doc.createElement("canvas");
      const g = canvas.getContext("2d", { willReadFrequently: true });
      return async (video) => {
        const w = video.videoWidth, h = video.videoHeight;
        if (!w || !h) return null;
        const scale = Math.min(1, 640 / Math.max(w, h));
        canvas.width = Math.round(w * scale);
        canvas.height = Math.round(h * scale);
        g.drawImage(video, 0, 0, canvas.width, canvas.height);
        const frame = g.getImageData(0, 0, canvas.width, canvas.height);
        return win.jsQR(frame.data, frame.width, frame.height, { inversionAttempts: "dontInvert" })?.data ?? null;
      };
    }

    async function startCamera() {
      if (stream || timer) return;
      timer = -1;
      try {
        stream = await win.navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      } catch {
        stream = null;
        timer = 0;
        if (S.view?.name === "link" && S.view.mode === "scan") { S.view = { name: "link", mode: "refused" }; render(); }
        return;
      }
      if (S.view?.name !== "link" || S.view.mode !== "scan") { stopCamera(); return; }
      const video = host.querySelector('[data-role="camera"]');
      video.srcObject = stream;
      try { await video.play(); } catch { /* muted inline video plays without a gesture */ }
      decoder = decoder || await loadDecoder();
      const tick = async () => {
        if (!stream) return;
        const live = host.querySelector('[data-role="camera"]');
        let text = null;
        try { text = live && decoder ? await decoder(live) : null; } catch { text = null; }
        if (!stream) return;
        if (text !== null) {
          stopCamera();
          const link = parseLink(text);
          if (link) await openLink(link);
          else { S.view = { name: "link", mode: "not-taurifer" }; render(); }
          return;
        }
        timer = setTimeout(tick, 150);
      };
      timer = setTimeout(tick, 150);
    }

    function stopCamera() {
      if (timer > 0) clearTimeout(timer);
      timer = 0;
      if (stream) for (const track of stream.getTracks()) track.stop();
      stream = null;
    }

    /* ------------------------------------------------------------ events */

    const actions = {
      back: () => go(null),
      "open-client-back": () => go({ name: "client", id: S.view.id }),
      "open-client": (node) => go({ name: "client", id: node.dataset.id }, { tab: "clients" }),
      add: () => { reset("clientName", "program"); go({ name: "add" }, { tab: "clients" }); },
      "pick-program": (node) => { drafts.program = node.dataset.value; render(); },
      "add-continue": continueAdd,
      choose: () => { reset("program"); go({ name: "choose", id: S.view.id }); },
      "choose-continue": () => continueChoose(false),
      "replace-confirm": () => continueChoose(true),
      loads: () => { reset("loads", "message"); go({ name: "loads", id: S.view.id }); },
      "create-link": createLink,
      "new-update-link": () => openUpdateLink(S.view.id),
      retry: () => { const v = S.view; send(v.id, v.message || ""); },
      copy: copyLink,
      share: shareLink,
      "share-file": () => shareFile(programFile(client(S.view.id))),
      "show-link": () => {
        const held = S.links.get(S.view.id);
        go({ name: held.kind === "update" ? "update" : "handoff", id: S.view.id, phase: "ready", link: held.link, expiresAt: held.expiresAt });
      },
      sessions: () => { S.openSession = null; go({ name: "sessions", id: S.view.id }); },
      "toggle-session": (node) => { S.openSession = S.openSession === node.dataset.id ? null : node.dataset.id; render(); },
      adjust: async () => {
        const c = client(S.view.id ?? review?.clientId);
        if (!c || !c.currentProgramId) return;
        const data = S.reviews.get(c.id)?.ok ? S.reviews.get(c.id) : await loadReview(c.id);
        if (data && !data.ok) { render(); return; }
        // Keep editing returns to the same editor, with its edits and Undo, unless sessions arrived since it was saved.
        // The store keeps the canonical program, so the copy is recognised by when it was saved, not by its bytes.
        if (review?.from === "adjust" && review.clientId === c.id && review.programId === c.currentProgramId
          && review.savedAt === programOf(c).updatedAt && review.savedAt > (updatesOf(c.id)[0]?.receivedAt ?? "")) {
          go({ name: "program", id: review.programId }, { tab: "clients" });
          return;
        }
        if (!await reconcileCopy(c, data) || S.stale) return;
        openEditor({ programId: c.currentProgramId, from: "adjust", fromId: c.id });
      },
      "adjust-done": async () => {
        const c = client(review?.clientId);
        if (!c) return;
        const data = S.reviews.get(c.id)?.ok ? S.reviews.get(c.id) : await loadReview(c.id);
        if (!canSendUpdate(c, data)) { go({ name: "client", id: c.id }); return; }
        go({ name: "update", id: c.id, phase: "message" });
      },
      "update-create": async () => {
        const c = client(S.view.id);
        const saved = settle(await studio.setUpdateMessage({ clientId: c.id, message: (drafts.updateMessage ?? c.updateMessage ?? "").trim() }));
        if (!saved.ok) return;
        reset("updateMessage");
        await sendUpdate(c.id);
      },
      "update-retry": () => sendUpdate(S.view.id),
      "open-review": async () => { const id = S.view.id; await loadReview(id); go({ name: "client", id }); },
      "browser-continue": () => {
        // A device whose data was cleared stays marked as lost: the restore-your-backup notice stays beside the sessions.
        const link = S.view.link;
        S.first = false;
        S.view = null;
        return openLink(link);
      },
      rename: () => { reset("renameName"); go({ name: "rename", id: S.view.id }); },
      "rename-save": saveRename,
      remove: () => {
        const c = client(S.view.id);
        S.dialog = { kind: "remove", title: t("studio.remove.title", { name: c.name }),
          body: counted("studio.remove.body", sessionCount(c.id), { name: first(c.name), program: programOf(c)?.name ?? "", n: sessionCount(c.id) }),
          buttons: `<button type="button" class="btn btn--danger" data-act="remove-confirm">${esc(t("studio.remove.confirm"))}</button>${btn("steel", t("dialog.import.cancel"), "dialog-cancel")}` };
        render();
      },
      "remove-confirm": async () => {
        const id = S.view.id;
        const removed = settle(await studio.removeClient({ id }));
        S.dialog = null;
        if (!removed.ok) { render(); return; }
        S.links.delete(id);
        go(null);
      },
      "not-now": async () => { settle(await studio.dismissBackupPrompt({ id: S.view.id })); render(); },
      "client-program": () => openEditor({ programId: client(S.view.id).currentProgramId, from: "client", fromId: S.view.id }),
      "dialog-cancel": () => { S.dialog = null; importText = null; pending?.(false); pending = null; render(); },
      reload: () => win.location.reload(),
      start,
      import: () => { fileInput.value = ""; fileInput.click(); },
      "import-replace": replaceAll,
      export: exportBackup,
      "tab-backup": () => go(null, { tab: "backup" }),
      "lost-empty": () => {
        studio.dismissLost();
        S.lost = false;
        render();
        openAddressLink();
      },
      "safari-how": () => { S.safariHow = true; render(); },
      "clear-search": () => { S.query = ""; render(); host.querySelector('[data-role="search"]')?.focus(); },
      trainer: () => { reset("trainerName", "trainerReg"); go({ name: "trainer" }, { tab: "programs" }); },
      "trainer-save": saveTrainer,
      "new-program": () => {
        const from = S.view?.name === "add" ? "add" : S.view?.name === "choose" ? "client" : "programs";
        // With programs to start from, the trainer chooses: from scratch, or from one of theirs (owner, 2026-11-29).
        if (!trainerPrograms().length) { openEditor({ from, fromId: S.view?.id ?? null }); return; }
        go({ name: "new-start", from, fromId: S.view?.id ?? null }, { tab: from === "programs" ? "programs" : "clients" });
      },
      "new-empty": () => openEditor({ from: S.view.from, fromId: S.view.fromId }),
      "new-from": async (node) => {
        const v = S.view, source = ws().programs[node.dataset.id];
        if (!source) return;
        const copied = settle(await studio.copyProgram({ sourceId: source.id, namePattern: t("studio.new.copy_name") }));
        if (!copied.ok) { if (copied.code !== "stale" && copied.code !== "storage-full") toast(t("toast.program_save_failed")); return; }
        openEditor({ programId: copied.id, from: v.from, fromId: v.fromId });
      },
      "new-back": () => (S.view.from === "add" ? go({ name: "add" }) : go({ name: "choose", id: S.view.fromId })),
      "open-program": (node) => openEditor({ programId: node.dataset.id, from: "programs" }),
      "editor-back": () => {
        const from = review?.from, fromId = review?.fromId, programId = review?.programId;
        if (from === "add") { if (programId) drafts.program = programId; go({ name: "add" }); return; }
        go({ name: review?.clientId ? "client" : "choose", id: review?.clientId || fromId });
      },
      "confirm-go": () => settleConfirm(true),
      "confirm-keep": () => settleConfirm(false),
      "open-unassigned": (node) => go({ name: "open", phase: "unknown", updateId: node.dataset.id, id: null }, { tab: "clients" }),
      "open-retry": () => openLink(S.view.link),
      "open-move": () => { const update = ws().updates[S.view.updateId]; reset("assignTo"); go({ name: "open", phase: "unknown", updateId: update.id, id: null, moving: update.clientId }); },
      "pick-assign": (node) => { drafts.assignTo = node.dataset.value; render(); },
      "assign-save": () => {
        if (drafts.assignTo === NEW_CLIENT) { reset("clientName"); go({ ...S.view, name: "assign-new" }); return; }
        if (drafts.assignTo) return assignTo(drafts.assignTo);
      },
      "assign-back": () => go({ ...S.view, name: "open", phase: "unknown" }),
      "assign-new-save": async () => {
        const name = (drafts.clientName || "").trim();
        if (!name) return;
        const added = settle(await studio.addClient({ name }));
        if (!added.ok) return;
        await assignTo(added.id);
      },
      language: () => chooseDialog("language"),
      appearance: () => chooseDialog("appearance"),
      "set-language": (node) => { S.lang = node.dataset.value; S.dialog = null; if (storage) writePrefs(storage, S); render(); },
      "set-appearance": (node) => { S.theme = node.dataset.value; S.dialog = null; if (storage) writePrefs(storage, S); applyTheme(doc, S.theme, media); render(); },
      link: () => { stopCamera(); go({ name: "link", mode: "paste" }, { tab: "clients" }); },
      scan: () => { S.view = { name: "link", mode: "scan" }; render(); },
      "paste-open": () => {
        const link = parseLink(drafts.pasted);
        if (!link) { S.view = { name: "link", mode: "invalid" }; render(); host.querySelector('[data-draft="pasted"]')?.focus(); return; }
        openLink(link);
      },
    };

    async function onClick(event) {
      const tabNode = event.target.closest("[data-tab]");
      if (tabNode) { if (S.stale) return; reset("pasted"); go(null, { tab: tabNode.dataset.tab }); return; }
      const node = event.target.closest("[data-act]");
      if (!node || node.disabled) return;
      const act = node.dataset.act;
      if (S.stale && act !== "reload") return;
      if (S.busy) return;
      const handler = actions[act];
      if (!handler) return;
      S.opener = controlSelector(node);
      pendingFocus = null;
      S.busy = true;
      // Shown on the page so a test can wait for the action to finish instead of guessing how long it takes.
      doc.documentElement.toggleAttribute("data-studio-busy", true);
      try { await handler(node); }
      finally { S.busy = false; restoreFocus(); doc.documentElement.removeAttribute("data-studio-busy"); }
    }

    host.addEventListener("click", onClick);
    nav.addEventListener("click", onClick);
    dialog.addEventListener("click", onClick);
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      if (!S.stale) { S.dialog = null; importText = null; render(); }
    });
    host.addEventListener("input", (event) => {
      const target = event.target;
      if (target.dataset.draft) {
        drafts[target.dataset.draft] = target.value;
        if (target.dataset.draft === "clientName") host.querySelector('[data-act="add-continue"]')?.toggleAttribute("disabled", !target.value.trim() || !(drafts.program ?? trainerPrograms()[0]?.id));
      } else if (target.dataset.load) {
        (drafts.loads || (drafts.loads = {}))[target.dataset.load] = target.value;
        // The day's "n of m set" follows the fields without redrawing them, so focus stays where the trainer is typing.
        const section = target.closest(".ts-sec");
        const counter = section?.querySelector(".ts-label__right");
        if (counter) {
          const inputs = [...section.querySelectorAll("[data-load]")];
          counter.textContent = t("studio.loads.set_count", { n: inputs.filter((input) => input.value.trim() !== "").length, m: inputs.length });
        }
      } else if (target.dataset.role === "search") {
        S.query = target.value;
        const all = clients();
        const query = S.query.trim().toLocaleLowerCase(locale());
        const shown = query ? all.filter((c) => c.name.toLocaleLowerCase(locale()).includes(query)).length : all.length;
        host.querySelector('[data-role="count"]').textContent = query ? t("studio.clients.search_count.other", { n: shown, m: all.length })
          : t(all.length === 1 ? "studio.clients.count.one" : "studio.clients.count.other", { n: all.length });
        host.querySelector('[data-role="results"]').innerHTML = clientResults(all, query, backupPrompt(), S.view?.id, onIos() && !installed());
      }
    });
    fileInput.addEventListener("change", () => { const file = fileInput.files?.[0]; if (file) chooseImport(file); });
    media(WIDE).addEventListener?.("change", render);
    media("(prefers-color-scheme: dark)").addEventListener?.("change", () => { if (S.theme === "system") applyTheme(doc, S.theme, media); });
    doc.addEventListener("visibilitychange", () => { if (doc.hidden) stopCamera(); else if (S.view?.name === "link" && S.view.mode === "scan") startCamera(); });

    applyTheme(doc, S.theme, media);
    render();
    // A sessions link in the address of a browser with no client list (none yet, or lost): the landing says so and
    // saves nothing (slice 6). Otherwise the link opens, after the first run when there is one (slice 5).
    const addressLink = win.location.hash && Contract.parseLocator(win.location.hash) ? win.location.href : null;
    if (addressLink && (S.first || S.lost || (!clients().length && !unassigned().length))) {
      try { win.history.replaceState(null, "", win.location.pathname + win.location.search); } catch { /* the address keeps the link */ }
      S.view = { name: "browser", link: addressLink };
      render();
    } else openAddressLink();
    return { render, state: S };
  }

  /** What a page that cannot open the workspace says above Reload (owner, 2026-11-29). Nothing is changed on the
   *  device. Importing a backup needs an open workspace, so the unreadable list's page offers Reload only. */
  const REFUSALS = Object.freeze({
    "newer-schema": "studio.stale.newer",
    "invalid-stored-data": "studio.stale.invalid",
    "storage-unavailable": "studio.stale.storage",
    "storage-error": "studio.stale.storage",
    "boot-failed": "studio.stale.storage",
  });
  /** A page that cannot open the workspace: written by a newer site, records that do not validate, or storage this
   *  browser will not give the site. */
  function mountRefusal({ document: doc, window: win, code }) {
    const Strings = win.TauriferStudioStrings;
    const prefs = (() => { try { return readPrefs(win.localStorage); } catch { return { lang: null, theme: "system" }; } })();
    const lang = prefs.lang || detectLang(win);
    applyTheme(doc, prefs.theme, (query) => win.matchMedia(query));
    const table = lang === "pt" ? Strings?.PT : Strings?.EN;
    doc.documentElement.classList.add("ts");
    doc.documentElement.dataset.studioScreen = `refused:${code}`;
    if (!table) return;
    const host = doc.querySelector("#studio");
    const sentence = REFUSALS[code] ?? null;
    host.innerHTML = `<div class="ts-shell ts-shell--single ts-shell--bare" data-show="main"><section class="ts-pane ts-main"><div class="ts-main__inner">
      <p class="ts-eyebrow">${esc(table["studio.name"])}</p>
      ${sentence ? `<p class="lede ts-lede">${esc(table[sentence])}</p>` : ""}
      <div class="ts-actions"><button type="button" class="btn btn--cta btn--noarrow" data-act="reload">${esc(table["studio.stale.reload"])}</button></div></div></section></div>`;
    host.hidden = false;
    // The dock is hidden the way the first run hides it: the app's styles.css shows `nav` whatever its hidden attribute.
    doc.documentElement.classList.add("ts-pushed");
    doc.querySelector("body > nav").hidden = true;
    host.querySelector('[data-act="reload"]').addEventListener("click", () => win.location.reload());
  }

  const api = Object.freeze({ PREFS_KEY, COUNTED_NOUNS, mount, mountRefusal, readPrefs, applyTheme, prescription });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.TauriferStudioUi = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
