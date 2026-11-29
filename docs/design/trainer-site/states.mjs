// The candidate screens of the trainer site. The site does not exist yet, so every frame is drawn on the app itself:
// capture.mjs opens a real catalog state (the same seed, clock and scenario the screen catalog draws), keeps the
// app's stylesheet, tokens, fonts, dock and components, and puts the site's content in place of the app's views.
// Where the site reuses the program editor, the frame IS the app's installed editor, driven for real (day tab,
// exercise sheet, swap through the picker); only the client's note and the "Swapped" tag are added to it.
//
// A state returns one of:
//   { kind: "site", tab, list?, main?, foot?, single?, bare?, dialog?, scroll? }   the shell with a list pane and a main pane
//   { kind: "editor", tab, list, steps, inject? }                                the app's own editor, plus the laptop shell
// On a phone a state shows the main pane when it has one, else the list with the dock. On a laptop it shows the rail,
// the list and the main pane side by side.

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const icon = (name) => `<span class="icon-mask icon-mask--${name}" aria-hidden="true"></span>`;
const chev = `<span class="chevron" aria-hidden="true"></span>`;
const steel = (label, extra = "") => `<button type="button" class="btn btn--steel ${extra}">${esc(label)}</button>`;
const cta = (label, extra = "", attrs = "") => `<button type="button" class="btn btn--cta btn--noarrow ${extra}" ${attrs}>${esc(label)}</button>`;
const link = (label, extra = "") => `<button type="button" class="text-link ${extra}">${esc(label)}</button>`;
const caption = (text, extra = "") => `<p class="ts-caption ${extra}">${esc(text)}</p>`;
const strong = (text) => `<p class="ts-strong">${esc(text)}</p>`;
const label = (text, right = "") => `<p class="section-label ts-label">${esc(text)}${right ? `<span class="ts-label__right">${esc(right)}</span>` : ""}</p>`;
const field = (lab, value, { area = false, placeholder = "" } = {}) => `<label class="field ts-field">${esc(lab)}${area
  ? `<textarea rows="3" placeholder="${esc(placeholder)}">${esc(value)}</textarea>`
  : `<input type="text" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off">`}</label>`;
const row = (title, sub, { meta = "", go = true, tag = "button", on = false, extra = "" } = {}) =>
  `<${tag}${tag === "button" ? ' type="button"' : ""} class="listrow ts-row ${on ? "is-on" : ""} ${go ? "" : "listrow--static"} ${extra}"${on ? ' aria-current="true"' : ""}><div class="listrow__main"><div class="listrow__title">${esc(title)}</div>${sub ? `<div class="listrow__sub">${esc(sub)}</div>` : ""}</div>${meta ? `<span class="listrow__meta ts-new">${esc(meta)}</span>` : ""}${go ? chev : ""}</${tag}>`;
const choice = (title, sub, on) => `<label class="listrow ts-row ts-choice"><div class="listrow__main"><div class="listrow__title">${esc(title)}</div>${sub ? `<div class="listrow__sub">${esc(sub)}</div>` : ""}</div><span class="ts-radio${on ? " is-on" : ""}" aria-hidden="true"></span></label>`;
const head = (back, title, sub = "", action = "") => `<div class="ts-bar">${back ? `<button type="button" class="back-link">${esc(back)}</button>` : "<span></span>"}${action ? `<button type="button" class="link-accent">${esc(action)}</button>` : ""}</div>
  <div class="pagehead ts-head"><div class="pagehead__titles"><h2 class="page-title">${esc(title)}</h2>${sub ? `<p class="lede ts-sub">${esc(sub)}</p>` : ""}</div></div>`;
const qrBlock = (svg, aria) => `<div class="ts-qr" role="img" aria-label="${esc(aria)}">${svg}</div>`;
const linkLine = (origin) => `<p class="share-setup__link" tabindex="0">${esc(origin)}/#r=Qm9vdHN0cmFwRGVtb0lkAA.ZGVtby1rZXktbm90LXJlYWwtbm90LWEtcmVjb3JkLXh5</p>`;
const first = (name) => name.split(" ")[0];

/** The client list: the list pane of every Clients state. */
function clientList(t, d, { selected = "", stage = "received", query = "", prompt = "quiet", unassigned = false, safari = false } = {}) {
  const marina = {
    none: null,
    handed: t("studio.status.handoff_link", { when: d("today"), date: d("expiresShort") }),
    received: t("studio.status.received.other", { n: 10, when: d("yesterday") }),
    saved: t("studio.status.received.other", { n: 10, when: d("yesterday") }),
    updated: t("studio.status.update_link", { when: d("today"), date: d("expiresShort") }),
  }[stage];
  const all = [
    marina && [d("client"), marina, stage === "received" ? t("studio.status.new") : ""],
    [d("c2"), t("studio.status.handoff_link", { when: d("c2when"), date: d("c2until") })],
    [d("c3"), t("studio.status.received.other", { n: 6, when: d("c3when") })],
    [d("c4"), t("studio.status.link_expired", { date: d("c4date") })],
    [d("c5"), t("studio.status.received.other", { n: 8, when: d("c5when") })],
    [d("c6"), t("studio.status.no_link")],
  ].filter(Boolean);
  const shown = query ? all.filter(([name]) => name.toLowerCase().includes(query)) : all;
  const count = query ? t("studio.clients.search_count.other", { n: shown.length, m: all.length }) : t("studio.clients.count.other", { n: all.length });
  return `<div class="pagehead ts-head"><div class="pagehead__titles"><h2 class="page-title">${esc(t("studio.nav.clients"))}</h2><p class="lede ts-sub">${esc(count)}</p></div>
      <div class="pagehead__actions"><button type="button" class="link-accent ts-add">${icon("plus")}${esc(t("studio.clients.add"))}</button></div></div>
    <div class="hist-search ts-search"><input type="search" value="${esc(query)}" placeholder="${esc(t("studio.clients.search"))}" aria-label="${esc(t("studio.clients.search"))}" autocomplete="off"></div>
    <div class="ts-tools"><button type="button" class="text-link">${esc(t("studio.link.title"))}</button>${!query && prompt === "quiet" ? `<button type="button" class="text-link ts-backupline">${esc(t("studio.clients.last_backup", { when: d("backupWhen") }))}</button>` : ""}</div>
    ${query || prompt === "quiet" ? ""
    : `<div class="ts-notice" role="status"><p>${esc(prompt === "old" ? t("studio.backup.prompt_old", { when: d("backupOld") }) : t("studio.backup.prompt_never"))}</p>${link(t("settings.storage.backup_now"))}</div>`}
    ${safari ? `<div class="ts-notice" role="note"><p>${esc(t("studio.safari.line"))}</p>${link(t("studio.safari.how"))}</div>` : ""}
    ${query && !shown.length ? `<div class="ts-none"><p>${esc(t("studio.clients.none", { q: query }))}</p>${link(t("studio.clients.clear_search"))}</div>` : ""}
    <div class="ts-rows">${unassigned ? row(t("studio.clients.unassigned"), `${d("program")} · ${t("studio.status.received.other", { n: 10, when: d("today") })}`, { on: true }) : ""}${shown.map(([name, sub, meta]) => row(name, sub, { meta, on: name === selected })).join("")}</div>`;
}

function programList(t, d, { selected = "" } = {}) {
  const rows = [
    [d("program"), `${t("studio.program.meta", { d: 3, w: 7 })} · ${t("studio.programs.used.other", { n: 3 })}`],
    [d("p2"), `${t("studio.program.meta", { d: 4, w: 6 })} · ${t("studio.programs.used.other", { n: 2 })}`],
    [d("p3"), `${t("studio.program.meta", { d: 4, w: 8 })} · ${t("studio.programs.used.none")}`],
  ];
  return `<div class="pagehead ts-head"><div class="pagehead__titles"><h2 class="page-title">${esc(t("studio.programs.title"))}</h2></div>
      <div class="pagehead__actions"><button type="button" class="link-accent ts-add">${icon("plus")}${esc(t("studio.programs.new"))}</button></div></div>
    <p class="lede ts-lede">${esc(t("studio.programs.lede"))}</p>
    <div class="ts-rows">${rows.map(([name, sub]) => row(name, sub, { on: name === selected })).join("")}</div>
    <section class="ts-sec">${label(t("studio.first.you_title"))}<div class="ts-rows">${row(d("trainer"), d("registration"))}</div></section>`;
}

const pick = (text) => `<div class="ts-pick"><p>${esc(text)}</p></div>`;

/** One of the link errors: a title, what happened, what to do, one action at most. */
function openError(t, d, kind, { sub, hint, action } = {}) {
  return {
    kind: "site", tab: "clients", list: clientList(t, d, { stage: "handed" }),
    main: `${head(t("studio.back.clients"), t(`studio.open.${kind}.title`))}
      <p class="ts-strong">${esc(sub)}</p>${caption(hint)}
      <div class="ts-actions">${action ? cta(action) : ""}${steel(t("studio.open.to_clients"))}</div>`,
  };
}

function summary(t, d) { return t("studio.open.summary.other", { n: 10, program: d("program"), from: d("from"), to: d("to") }); }

/** The review of one client: what the trainer wants to know about the sessions they did not see. */
function review(t, d, x, { status, statusExtra = "" } = {}) {
  const name = first(d("client"));
  const days = [d("day1"), d("day2"), d("day3")];
  const weeks = [[1, 1, 1], [1, 1, 1], [1, 1, 0], [1, 0, 1]];
  const cell = (done) => `<span class="ts-att__cell${done ? " is-done" : ""}" role="img" aria-label="${esc(t(done ? "studio.review.att_done" : "studio.review.att_missed"))}"></span>`;
  const loads = [
    ["hack", "90", "110", 1], ["legcurl", "40", "45", 1], ["legpress", "140", "170", 1], ["rdl", "60", "70", 1],
    ["mpress", "25", "25", 0, true], ["pulldown", "45", "50", 1], ["pecdeck", "35", "40", 1], ["curl", "20", "20", 0],
  ];
  const bars = [["studio.review.effort_0", 38], ["studio.review.effort_2", 61], ["studio.review.effort_4", 9]];
  return `${head(t("studio.back.clients"), d("client"), `${d("program")} · ${t("studio.program.meta", { d: 3, w: 7 })}`)}
    <div class="ts-status" role="status">${icon("check")}<div><p>${esc(status)}</p>${statusExtra}</div></div>
    <section class="ts-sec">${label(t("studio.review.attendance"), t("studio.review.att_total", { n: 10, m: 12 }))}
      <div class="ts-att" role="table"><span></span>${days.map((n) => `<span class="ts-att__h">${esc(n)}</span>`).join("")}<span></span>
        ${weeks.map((w, i) => `<span class="ts-att__w">${esc(t("studio.review.week_short", { n: i + 1 }))}</span>${w.map(cell).join("")}<span class="ts-att__n">${w.reduce((a, b) => a + b, 0)}/3</span>`).join("")}</div>
      <p class="ts-legend"><span class="ts-att__cell is-done"></span>${esc(t("studio.review.att_done"))}<span class="ts-att__cell"></span>${esc(t("studio.review.att_missed"))}</p></section>
    <section class="ts-sec">${label(t("studio.review.notes", { name }))}
      <div class="ts-note"><p class="ts-note__on">${esc(x.names.mpress)}</p><p class="ts-note__meta">${esc(t("studio.review.note_meta", { day: d("day2"), date: d("noteDate") }))}</p><p class="ts-quote">${esc(d("note1"))}</p></div>
      <div class="ts-note"><p class="ts-note__on">${esc(t("studio.review.session_note"))}</p><p class="ts-note__meta">${esc(t("studio.review.note_meta", { day: d("day3"), date: d("note2Date") }))}</p><p class="ts-quote">${esc(d("note2"))}</p></div></section>
    <section class="ts-sec" id="tsLoads">${label(t("studio.review.loads"))}
      <table class="ts-table"><thead><tr><th>${esc(t("studio.review.col_exercise"))}</th><th>${esc(t("studio.review.w1"))}</th><th>${esc(t("studio.review.now"))}</th></tr></thead><tbody>
        ${loads.map(([k, a, b, up, note]) => `<tr><td>${esc(x.names[k])}${note ? `<span class="ts-table__note">${esc(t("studio.review.has_note"))}</span>` : ""}</td><td class="ts-num ts-num--was">${a}</td><td class="ts-num">${up ? `<span class="ts-up" aria-hidden="true">↑</span>` : `<span class="ts-flat" aria-hidden="true">=</span>`}${b}</td></tr>`).join("")}
      </tbody></table>${caption(t("studio.review.loads_note"))}</section>
    <section class="ts-sec">${label(t("studio.review.effort"))}${caption(t("studio.review.effort_sub", { name, n: 108 }))}
      <div class="ts-effort">${bars.map(([k, n]) => `<div class="ts-effort__row"><span>${esc(t(k))}</span><span class="ts-effort__bar"><i style="width:${Math.round(n / 61 * 100)}%"></i></span><span class="ts-num">${esc(t("studio.review.sets", { n }))}</span></div>`).join("")}</div></section>
    <div class="ts-rows ts-sec">${row(t("studio.review.all.other", { n: 10 }), "")}${row(t("studio.client.program_row"), d("program"))}</div>`;
}

const diffRow = (t, d, x) => `<div class="ts-diff"><div class="ts-diff__row"><p class="ts-diff__day">${esc(d("day2"))}</p><p class="ts-diff__name">${esc(x.names.newpress)}</p><span class="ts-diff__tag">${esc(t("relay.update.tag.swapped"))}</span><p class="ts-diff__was"><s>${esc(x.names.mpress)}</s></p><p class="ts-diff__now">2 × 4–8 · 10 kg</p></div></div>`;

export const STATES = [
  // ---- Slice 5 ------------------------------------------------------------------------------------------------
  { id: "first-run", slice: 5, title: "First run · what this is, where data lives, your name once", build: (t, d) => ({
    kind: "site", tab: null, bare: true, single: true,
    main: `<p class="ts-eyebrow">${esc(t("studio.name"))}</p><h1 class="page-title ts-hero">${esc(t("studio.first.title"))}</h1>
      <p class="ts-body">${esc(t("studio.first.what"))}</p>
      <section class="ts-sec">${label(t("studio.first.where_title"))}<p class="ts-body">${esc(t("studio.first.where"))}</p><p class="ts-warn">${esc(t("studio.first.loss"))}</p></section>
      <section class="ts-sec">${label(t("studio.first.you_title"))}
        ${field(t("relay.share.name_label"), "")}${field(t("relay.share.registration_label"), "", { placeholder: t("relay.share.registration_placeholder") })}
        ${caption(t("studio.first.you_note"), "ts-gap")}</section>
      <div class="ts-actions">${cta(t("studio.first.start"))}${link(t("studio.first.import"), "text-link--center")}</div>`,
  }) },
  { id: "first-run-ios", slice: 5, title: "First run on iPhone and iPad · add to the Home Screen, and why", build: (t) => ({
    kind: "site", tab: null, bare: true, single: true,
    main: `<p class="ts-eyebrow">${esc(t("studio.name"))}</p><h1 class="page-title ts-hero">${esc(t("studio.first.title"))}</h1>
      <section class="ts-sec">${label(t("studio.first.where_title"))}<p class="ts-body">${esc(t("studio.first.where"))}</p><p class="ts-warn">${esc(t("studio.first.loss"))}</p></section>
      <section class="ts-sec">${label(t("studio.first.ios_title"))}<p class="ts-body">${esc(t("studio.first.ios"))}</p>${caption(t("studio.first.ios_how"))}${caption(t("studio.first.ios_links"))}</section>
      <section class="ts-sec">${label(t("studio.first.you_title"))}
        ${field(t("relay.share.name_label"), "")}${field(t("relay.share.registration_label"), "", { placeholder: t("relay.share.registration_placeholder") })}
        ${caption(t("studio.first.you_note"), "ts-gap")}</section>
      <div class="ts-actions">${cta(t("studio.first.start"))}${link(t("studio.first.import"), "text-link--center")}</div>`,
  }) },
  { id: "clients", slice: 5, title: "Clients · status lines, search, the backup prompt", build: (t, d) => ({
    kind: "site", tab: "clients", list: clientList(t, d, { stage: "received", prompt: "never" }), main: null, placeholder: pick(t("studio.clients.pick")),
  }) },
  { id: "clients-search", slice: 5, title: "Clients · searching", build: (t, d) => ({
    kind: "site", tab: "clients", list: clientList(t, d, { stage: "received", query: d("query") }), main: null, placeholder: pick(t("studio.clients.pick")),
  }) },
  { id: "clients-search-none", slice: 5, title: "Clients · a search with no results", build: (t, d) => ({
    kind: "site", tab: "clients", list: clientList(t, d, { stage: "received", query: d("queryNone") }), main: null, placeholder: pick(t("studio.clients.pick")),
  }) },
  { id: "clients-safari", slice: 5, title: "Clients in a Safari tab · the standing line until the site is on the Home Screen", build: (t, d) => ({
    kind: "site", tab: "clients", list: clientList(t, d, { stage: "received", safari: true }), main: null, placeholder: pick(t("studio.clients.pick")),
  }) },
  { id: "clients-backup-old", slice: 5, title: "Clients · the calm reminder when the last backup is old", build: (t, d) => ({
    kind: "site", tab: "clients", list: clientList(t, d, { stage: "received", prompt: "old" }), main: null, placeholder: pick(t("studio.clients.pick")),
  }) },
  { id: "clients-lost", slice: 5, title: "Clients · opens empty in a browser that had data before", build: (t) => ({
    kind: "site", tab: "clients",
    list: `<div class="pagehead ts-head"><div class="pagehead__titles"><h2 class="page-title">${esc(t("studio.nav.clients"))}</h2></div></div>
      <div class="ts-notice ts-notice--warn"><p class="ts-notice__title">${esc(t("studio.lost.title"))}</p><p>${esc(t("studio.lost.body"))}</p></div>
      ${caption(t("studio.lost.hint"), "ts-gap")}<div class="ts-actions">${cta(t("studio.backup.import"))}${steel(t("studio.lost.empty"))}</div>`,
    main: null, placeholder: "",
  }) },
  { id: "tab-stale", slice: 5, title: "Any screen · this tab is out of date", build: (t, d) => ({
    kind: "site", tab: "clients", list: clientList(t, d, { stage: "received" }), main: null, placeholder: pick(t("studio.clients.pick")),
    dialog: { title: t("studio.stale.title"), body: t("studio.stale.body"), buttons: cta(t("studio.stale.reload")) },
  }) },
  { id: "clients-empty", slice: 5, title: "Clients · empty", build: (t) => ({
    kind: "site", tab: "clients",
    list: `<div class="pagehead ts-head"><div class="pagehead__titles"><h2 class="page-title">${esc(t("studio.nav.clients"))}</h2></div></div>
      <div class="emptystate emptystate--today"><p class="emptystate__title">${esc(t("studio.clients.empty.title"))}</p><p class="emptystate__body">${esc(t("studio.clients.empty.body"))}</p>
      ${cta(t("studio.clients.add"))}${link(t("studio.first.import"), "text-link--center")}</div>`,
    main: null, placeholder: "",
  }) },
  { id: "client-add", slice: 5, title: "Add client · name, then one of your programs or a new one", build: (t, d) => ({
    kind: "site", tab: "clients", list: clientList(t, d, { stage: "none" }),
    main: `${head(t("studio.back.clients"), t("studio.clients.add"))}
      ${field(t("studio.add.name"), d("client"))}${caption(t("studio.add.name_note"), "ts-gap")}
      <section class="ts-sec">${label(t("studio.add.program_label"))}<div class="ts-rows">
        ${choice(d("program"), t("studio.program.meta", { d: 3, w: 7 }), true)}${choice(d("p2"), t("studio.program.meta", { d: 4, w: 6 }), false)}${choice(d("p3"), t("studio.program.meta", { d: 4, w: 8 }), false)}
        ${row(t("studio.add.build"), "")}</div>${caption(t("studio.add.copy_note"), "ts-gap")}</section>`,
    foot: cta(t("studio.add.next")),
  }) },
  { id: "program-build", slice: 5, title: "Build or edit a program · the app's own editor", build: (t, d) => ({
    kind: "editor", tab: "clients", list: clientList(t, d, { stage: "none" }), steps: [], forName: t("studio.editor.for", { name: d("client") }),
  }) },
  { id: "starting-loads", slice: 5, title: "Starting loads · one per exercise, all optional", build: (t, d, x) => {
    const name = first(d("client"));
    const load = (k, v) => `<div class="ts-load"><div class="ts-load__main"><p class="ts-load__name">${esc(x.names[k])}</p><p class="ts-load__rx">2 × 4–8</p></div><label class="ts-load__field"><input type="text" inputmode="decimal" value="${v}" aria-label="${esc(t("studio.loads.kg_aria", { exercise: x.names[k] }))}"><span>kg</span></label></div>`;
    return { kind: "site", tab: "clients", list: clientList(t, d, { stage: "none" }),
      main: `${head(t("studio.back.client", { name: t("studio.clients.add") }), t("studio.loads.title"), `${d("client")} · ${d("program")}`)}
        ${caption(t("studio.loads.lede", { name }))}
        <section class="ts-sec">${label(d("day1"), t("studio.loads.set_count", { n: 2, m: 2 }))}${load("hack", "90")}${load("legcurl", "40")}</section>
        <section class="ts-sec">${label(d("day2"), t("studio.loads.set_count", { n: 4, m: 6 }))}${load("legpress", "140")}${load("rdl", "60")}${load("mpress", "25")}${load("pulldown", "45")}${load("pecdeck", "")}${load("curl", "")}</section>
        <section class="ts-sec">${field(t("studio.message_to", { name }), d("message"), { area: true })}</section>`,
      foot: cta(t("relay.share.create")) };
  } },
  { id: "handoff-preparing", slice: 5, title: "Handoff · creating the encrypted link", build: (t, d) => ({
    kind: "site", tab: "clients", list: clientList(t, d, { stage: "none" }),
    main: `${head("", t("studio.handoff.title", { name: first(d("client")) }), `${d("program")} · ${t("studio.program.meta", { d: 3, w: 7 })}`)}
      <p class="ts-busy ts-caption" role="status">${esc(t("relay.share.preparing"))}</p>`,
    foot: `<button type="button" class="btn btn--steel" disabled>${esc(t("program.share_setup_copy"))}</button><button type="button" class="btn btn--cta btn--noarrow" disabled>${esc(t("program.share_setup_share"))}</button>`, footRow: true,
  }) },
  { id: "handoff", slice: 5, title: "Handoff · QR code and link, expiry and the bearer sentence", build: (t, d, x) => ({
    kind: "site", tab: "clients", list: clientList(t, d, { stage: "handed", selected: d("client") }),
    main: `${head("", t("studio.handoff.title", { name: first(d("client")) }), `${d("program")} · ${t("studio.program.meta", { d: 3, w: 7 })}`, t("dialog.done"))}
      ${qrBlock(x.qr, t("studio.handoff.title", { name: first(d("client")) }))}
      ${caption(t("studio.handoff.qr_hint", { name: first(d("client")) }), "ts-caption--center")}
      <p class="ts-strong ts-gap">${esc(t("relay.share.expiry", { date: d("expires") }))}</p>
      ${caption(t("studio.handoff.scope"))}${linkLine("https://taurifer.com")}`,
    foot: steel(t("program.share_setup_copy")) + cta(t("program.share_setup_share")), footRow: true,
  }) },
  { id: "handoff-unavailable-link", slice: 5, title: "Handoff · relay unavailable, the program fits a setup link", build: (t, d) => ({
    kind: "site", tab: "clients", list: clientList(t, d, { stage: "none" }),
    main: `${head("", t("studio.handoff.title", { name: first(d("client")) }), `${d("program")} · ${t("studio.program.meta", { d: 3, w: 7 })}`, t("dialog.done"))}
      <p class="ts-warn" role="status">${esc(t("studio.handoff.unavailable_fits"))}</p>${linkLine("https://taurifer.com/index.html#setup=v4.H4sIAAAAAAAAA")}
      ${caption(t("studio.handoff.unavailable_saved", { name: first(d("client")) }))}${link(t("relay.retry"))}`,
    foot: steel(t("program.share_setup_copy")) + cta(t("program.share_setup_share")), footRow: true,
  }) },
  { id: "handoff-unavailable-file", slice: 5, title: "Handoff · relay unavailable, the program is too large for a link", build: (t, d) => ({
    kind: "site", tab: "clients", list: clientList(t, d, { stage: "none" }),
    main: `${head("", t("studio.handoff.title", { name: first(d("client")) }), `${d("program")} · ${t("studio.program.meta", { d: 3, w: 7 })}`, t("dialog.done"))}
      <p class="ts-warn" role="status">${esc(t("relay.share.unavailable_file"))}</p>
      ${caption(t("studio.handoff.unavailable_saved", { name: first(d("client")) }))}${link(t("relay.retry"))}`,
    foot: steel(t("program.share_setup_file")),
  }) },
  ...[["client-handed", "Client · program handed over, no sessions yet", false], ["client-handed-backup", "Client · the backup prompt after each new client", true]].map(([id, title, ask]) => ({ id, slice: 5, title, build: (t, d) => {
    const name = first(d("client"));
    return { kind: "site", tab: "clients", list: clientList(t, d, { stage: "handed", selected: d("client") }),
      main: `${head(t("studio.back.clients"), d("client"), `${d("program")} · ${t("studio.program.meta", { d: 3, w: 7 })}`)}
        ${ask ? `<div class="ts-notice" role="status"><p>${esc(t("studio.backup.prompt_added", { name }))}</p><div class="ts-notice__actions">${link(t("settings.storage.backup_now"))}${link(t("summary.backup.dismiss"))}</div></div>` : ""}
        <div class="ts-status" role="status">${icon("check")}<div><p>${esc(t("studio.status.handoff_link", { when: d("today"), date: d("expires") }))}</p>${caption(t("studio.client.cant_tell"))}${link(t("studio.client.show_link"))}</div></div>
        ${caption(t("studio.client.waiting", { name }), "ts-gap")}
        <div class="ts-rows ts-sec">${row(t("studio.client.program_row"), d("program"))}${row(t("studio.loads.title"), t("studio.client.loads_row.other", { n: 6, m: 14 }))}${row(t("studio.client.new_link"), "")}${row(t("studio.client.replace_row"), "")}${row(t("studio.client.rename"), "")}</div>
        <div class="ts-sec">${link(t("studio.client.remove"), "ts-danger")}</div>` };
  } })),
  { id: "client-replace", slice: 5, title: "Client · replacing the program discards the changes made for this client", build: (t, d, x) => {
    const name = first(d("client"));
    return { kind: "site", tab: "clients", list: clientList(t, d, { stage: "updated", selected: d("client") }),
      main: `${head(t("studio.back.clients"), d("client"), `${d("program")} · ${t("studio.program.meta", { d: 3, w: 7 })}`)}
        <div class="ts-rows ts-sec">${row(t("studio.client.program_row"), d("program"))}${row(t("studio.client.replace_row"), "")}</div>`,
      dialog: { title: t("studio.replace.title", { name }), body: t("studio.replace.body.one", { name, program: d("program"), other: d("p2"), change: `${d("day2")} · ${x.names.newpress}` }),
        buttons: `<button type="button" class="btn btn--danger">${esc(t("studio.replace.confirm.one"))}</button>${steel(t("dialog.import.cancel"))}` } };
  } },
  { id: "client-rename", slice: 5, title: "Client · renaming", build: (t, d) => ({
    kind: "site", tab: "clients", list: clientList(t, d, { stage: "handed", selected: d("client") }),
    main: `${head(t("studio.back.client", { name: first(d("client")) }), t("studio.client.rename_title"))}
      ${field(t("studio.add.name"), d("client"))}${caption(t("studio.add.name_note"), "ts-gap")}`,
    foot: cta(t("studio.client.save")),
  }) },
  { id: "client-remove", slice: 5, title: "Client · removing deletes the links' record and the received sessions", build: (t, d) => {
    const name = first(d("client"));
    return { kind: "site", tab: "clients", list: clientList(t, d, { stage: "saved", selected: d("client") }),
      main: `${head(t("studio.back.clients"), d("client"), `${d("program")} · ${t("studio.program.meta", { d: 3, w: 7 })}`)}
        <div class="ts-rows ts-sec">${row(t("studio.client.program_row"), d("program"))}${row(t("studio.client.rename"), "")}</div><div class="ts-sec">${link(t("studio.client.remove"), "ts-danger")}</div>`,
      dialog: { title: t("studio.remove.title", { name: d("client") }), body: t("studio.remove.body", { name, program: d("program"), n: 10 }),
        buttons: `<button type="button" class="btn btn--danger">${esc(t("studio.remove.confirm"))}</button>${steel(t("dialog.import.cancel"))}` } };
  } },
  { id: "programs", slice: 5, title: "Your programs · the trainer's own library", build: (t, d) => ({
    kind: "site", tab: "programs", list: programList(t, d), main: null, placeholder: pick(t("studio.programs.pick")),
  }) },
  { id: "programs-empty", slice: 5, title: "Your programs · empty", build: (t) => ({
    kind: "site", tab: "programs",
    list: `<div class="pagehead ts-head"><div class="pagehead__titles"><h2 class="page-title">${esc(t("studio.programs.title"))}</h2></div></div>
      <div class="emptystate emptystate--today"><p class="emptystate__title">${esc(t("studio.programs.empty.title"))}</p><p class="emptystate__body">${esc(t("studio.programs.empty.body"))}</p>${cta(t("studio.programs.new"))}</div>`,
    main: null, placeholder: "",
  }) },
  { id: "program-open", slice: 5, title: "Your programs · one opened in the app's own editor", build: (t, d) => ({
    kind: "editor", tab: "programs", list: programList(t, d, { selected: d("program") }), steps: ["day2"],
  }) },
  ...[["backup", "Backup · export, import and the plain warning", false], ["backup-alt", "Backup, rejected alternative (owner, 2026-11-28) · your name here instead of on Programs", true]].map(([id, title, alt]) => ({ id, slice: 5, title, build: (t, d) => ({
    kind: "site", tab: "backup", single: true,
    main: `<div class="pagehead ts-head"><div class="pagehead__titles"><h2 class="page-title">${esc(t("studio.nav.backup"))}</h2></div></div>
      <div class="ts-notice ts-notice--warn"><p class="ts-notice__title">${esc(t("studio.backup.warning_title"))}</p><p>${esc(t("studio.backup.warning"))}</p></div>
      <p class="ts-strong ts-gap">${esc(t("settings.storage.last_backup_never"))}</p>
      <div class="ts-actions">${cta(t("studio.backup.export"))}</div>${caption(t("studio.backup.export_sub"), "ts-gap")}
      <div class="ts-rows ts-sec">${row(t("studio.backup.import"), t("studio.backup.import_sub"))}</div>
      ${alt ? `<section class="ts-sec">${label(t("studio.first.you_title"))}<div class="ts-rows">${row(d("trainer"), d("registration"))}</div></section>` : ""}<section class="ts-sec">${label(t("studio.backup.site_title"))}<div class="ts-rows">${row(t("settings.language"), d("language"))}${row(t("settings.appearance"), t("settings.appearance.system"))}</div>
        ${caption(t("studio.backup.device"), "ts-gap")}</section>`,
  }) })),
  { id: "backup-done", slice: 5, title: "Backup · after an export", build: (t, d) => ({
    kind: "site", tab: "backup", single: true,
    main: `<div class="pagehead ts-head"><div class="pagehead__titles"><h2 class="page-title">${esc(t("studio.nav.backup"))}</h2></div></div>
      <div class="ts-notice ts-notice--warn"><p class="ts-notice__title">${esc(t("studio.backup.warning_title"))}</p><p>${esc(t("studio.backup.warning"))}</p></div>
      <div class="ts-status ts-gap" role="status">${icon("check")}<div><p>${esc(t("studio.backup.last", { when: d("today"), n: 6, p: 3 }))}</p></div></div>
      <div class="ts-actions">${steel(t("studio.backup.export"))}</div>${caption(t("studio.backup.export_sub"), "ts-gap")}
      <div class="ts-rows ts-sec">${row(t("studio.backup.import"), t("studio.backup.import_sub"))}</div>`,
  }) },
  { id: "backup-import", slice: 5, title: "Backup · importing replaces what is on this device", build: (t, d) => ({
    kind: "site", tab: "backup", single: true,
    main: `<div class="pagehead ts-head"><div class="pagehead__titles"><h2 class="page-title">${esc(t("studio.nav.backup"))}</h2></div></div>
      <div class="ts-notice ts-notice--warn"><p class="ts-notice__title">${esc(t("studio.backup.warning_title"))}</p><p>${esc(t("studio.backup.warning"))}</p></div>
      <p class="ts-strong ts-gap">${esc(t("settings.storage.last_backup_never"))}</p><div class="ts-actions">${cta(t("studio.backup.export"))}</div>`,
    dialog: { title: t("dialog.import.title"), body: t("studio.backup.import_body", { date: d("backupDate"), n: 5, p: 3, m: 2, q: 2 }),
      buttons: `<button type="button" class="btn btn--danger">${esc(t("dialog.import.replace_all"))}</button>${steel(t("studio.backup.export_first"))}${steel(t("dialog.import.cancel"))}` },
  }) },

  // ---- Slice 6 ------------------------------------------------------------------------------------------------
  { id: "link-open", slice: 6, title: "Open a link · scan the client's code or paste the link", build: (t, d) => ({
    kind: "site", tab: "clients", list: clientList(t, d, { stage: "handed" }),
    main: `${head(t("studio.back.clients"), t("studio.link.title"))}${caption(t("studio.link.lede"))}
      <div class="ts-actions">${cta(t("studio.link.scan"))}</div>
      <section class="ts-sec">${field(t("studio.link.paste_label"), "", { placeholder: "https://studio.taurifer.com/#r=…" })}<div class="ts-actions">${steel(t("studio.link.open"))}</div></section>`,
  }) },
  { id: "link-scan", slice: 6, title: "Open a link · scanning", build: (t, d) => ({
    kind: "site", tab: "clients", list: clientList(t, d, { stage: "handed" }),
    main: `${head(t("studio.back.client", { name: t("studio.link.title") }), t("studio.link.scan"))}
      <div class="ts-camera" role="img" aria-label="${esc(t("studio.link.scan"))}"><span></span></div>
      ${caption(t("studio.link.scan_hint"), "ts-caption--center")}${caption(t("studio.link.scan_local"), "ts-caption--center")}`,
    foot: steel(t("dialog.import.cancel")),
  }) },
  { id: "link-camera-refused", slice: 6, title: "Open a link · camera permission refused", build: (t, d) => ({
    kind: "site", tab: "clients", list: clientList(t, d, { stage: "handed" }),
    main: `${head(t("studio.back.clients"), t("studio.link.title"))}
      <p class="ts-warn" role="status">${esc(t("studio.link.camera_refused"))}</p>${caption(t("studio.link.camera_refused_hint"))}
      <section class="ts-sec">${field(t("studio.link.paste_label"), "", { placeholder: "https://studio.taurifer.com/#r=…" })}<div class="ts-actions">${steel(t("studio.link.open"))}</div></section>`,
  }) },
  { id: "link-not-taurifer", slice: 6, title: "Open a link · the code is not a Taurifer link", build: (t, d) => ({
    kind: "site", tab: "clients", list: clientList(t, d, { stage: "handed" }),
    main: `${head(t("studio.back.clients"), t("studio.link.title"))}
      <p class="ts-warn" role="status">${esc(t("studio.link.not_taurifer"))}</p>
      <div class="ts-actions">${cta(t("studio.link.scan_again"))}</div>
      <section class="ts-sec">${field(t("studio.link.paste_label"), "", { placeholder: "https://studio.taurifer.com/#r=…" })}<div class="ts-actions">${steel(t("studio.link.open"))}</div></section>`,
  }) },
  { id: "link-paste-invalid", slice: 6, title: "Open a link · the pasted text is not a link", build: (t, d) => ({
    kind: "site", tab: "clients", list: clientList(t, d, { stage: "handed" }),
    main: `${head(t("studio.back.clients"), t("studio.link.title"))}${caption(t("studio.link.lede"))}
      <div class="ts-actions">${cta(t("studio.link.scan"))}</div>
      <section class="ts-sec">${field(t("studio.link.paste_label"), d("pasted"))}<p class="ts-warn" role="alert">${esc(t("studio.link.paste_invalid"))}</p><div class="ts-actions">${steel(t("studio.link.open"))}</div></section>`,
  }) },
  { id: "open-in-browser", slice: 6, title: "Sessions link · opened in a browser that has no client list", build: (t) => ({
    kind: "site", tab: null, bare: true, single: true,
    main: `<p class="ts-eyebrow">${esc(t("studio.name"))}</p><h1 class="page-title ts-hero">${esc(t("studio.browser.title"))}</h1>
      <p class="ts-body">${esc(t("studio.browser.body"))}</p>${caption(t("studio.browser.hint"))}
      <p class="share-setup__link" tabindex="0">https://studio.taurifer.com/#r=Qm9vdHN0cmFwRGVtb0lkAA.ZGVtby1rZXktbm90LXJlYWwtbm90LWEtcmVjb3JkLXh5</p>
      <div class="ts-actions">${cta(t("program.share_setup_copy"))}${steel(t("studio.browser.continue"))}</div>`,
  }) },
  { id: "open-already", slice: 6, title: "Sessions link · these sessions are already saved", build: (t, d) => {
    const name = first(d("client"));
    return { kind: "site", tab: "clients", list: clientList(t, d, { stage: "saved", selected: d("client") }),
      main: `${head(t("studio.back.clients"), t("studio.open.matched.title", { name: d("client") }))}
        <div class="ts-status" role="status">${icon("check")}<div><p>${esc(t("studio.open.already.body", { n: 10, name }))}</p>${caption(summary(t, d))}</div></div>`,
      foot: cta(t("studio.open.review")) };
  } },
  { id: "open-opening", slice: 6, title: "Sessions link · opening", build: (t, d) => ({
    kind: "site", tab: "clients", list: clientList(t, d, { stage: "handed" }),
    main: `${head(t("studio.back.clients"), t("studio.open.opening"))}<p class="ts-busy ts-caption" role="status">${esc(t("studio.open.opening_note"))}</p>`,
  }) },
  { id: "open-matched", slice: 6, title: "Sessions link · matched to its client and saved", build: (t, d) => {
    const name = first(d("client"));
    return { kind: "site", tab: "clients", list: clientList(t, d, { stage: "received", selected: d("client") }),
      main: `${head(t("studio.back.clients"), t("studio.open.matched.title", { name: d("client") }))}
        <div class="ts-status" role="status">${icon("check")}<div><p>${esc(summary(t, d))}</p>${caption(t("studio.open.matched.body", { name }))}</div></div>
        ${caption(t("studio.open.save_note", { date: d("expires") }), "ts-gap")}`,
      foot: cta(t("studio.open.review")) + link(t("studio.open.move", { name }), "text-link--center") };
  } },
  { id: "open-unknown", slice: 6, title: "Sessions link · this device doesn't know the client", build: (t, d) => ({
    kind: "site", tab: "clients", list: clientList(t, d, { stage: "none", unassigned: true }),
    main: `${head(t("studio.back.clients"), t("studio.open.unknown.title"))}
      <p class="ts-strong">${esc(summary(t, d))}</p>${caption(t("studio.open.unknown.body"))}${caption(t("studio.open.unknown.hint"))}
      <section class="ts-sec">${label(t("studio.open.unknown.choose"))}<div class="ts-rows">
        ${choice(t("studio.open.unknown.new"), "", false)}${choice(d("c3"), d("program"), true)}${choice(d("c2"), d("program"), false)}${choice(d("c5"), d("p2"), false)}</div>${caption(t("studio.open.unknown.held"), "ts-gap")}</section>`,
    foot: cta(t("studio.open.save", { name: first(d("c3")) })) + link(t("studio.open.later"), "text-link--center"),
  }) },
  { id: "open-expired", slice: 6, title: "Sessions link · expired", build: (t, d) => openError(t, d, "expired", { sub: t("studio.open.expired.sub"), hint: t("studio.open.expired.hint") }) },
  { id: "open-newer", slice: 6, title: "Sessions link · from a newer version", build: (t, d) => openError(t, d, "newer", { sub: t("studio.open.newer.sub"), hint: t("studio.open.newer.hint"), action: t("studio.open.reload") }) },
  { id: "open-incomplete", slice: 6, title: "Sessions link · incomplete or wrong key", build: (t, d) => openError(t, d, "incomplete", { sub: t("relay.open.incomplete.sub"), hint: t("relay.open.incomplete.hint") }) },
  { id: "open-unavailable", slice: 6, title: "Sessions link · relay unavailable", build: (t, d) => openError(t, d, "unavailable", { sub: t("studio.open.unavailable.sub"), hint: t("relay.open.unavailable.hint"), action: t("relay.retry") }) },
  { id: "open-full", slice: 6, title: "Sessions link · storage full, nothing partly saved", build: (t, d) => openError(t, d, "full", { sub: t("studio.open.full.sub"), hint: t("studio.open.full.hint", { date: d("expires") }), action: t("relay.retry") }) },
  { id: "review", slice: 6, title: "Client review · attendance by week and notes", build: (t, d, x) => ({
    kind: "site", tab: "clients", list: clientList(t, d, { stage: "saved", selected: d("client") }),
    main: review(t, d, x, { status: t("studio.review.range", { n: 10, from: d("from"), to: d("to") }) }), foot: cta(t("studio.review.adjust")),
  }) },
  { id: "review-loads", slice: 6, title: "Client review, scrolled · loads since the first week, effort, all sessions", build: (t, d, x) => ({
    kind: "site", tab: "clients", list: clientList(t, d, { stage: "saved", selected: d("client") }),
    main: review(t, d, x, { status: t("studio.review.range", { n: 10, from: d("from"), to: d("to") }) }), foot: cta(t("studio.review.adjust")), scroll: "#tsLoads",
  }) },
  { id: "sessions", slice: 6, title: "All sessions · every set as the client logged it", build: (t, d, x) => {
    const set = (k, sets, left) => `<div class="ts-set"><p class="ts-set__name">${esc(x.names[k])}</p><p class="ts-num ts-set__line">${sets} · ${esc(t("studio.sessions.left", { n: left }))}</p></div>`;
    const closed = (k, e, s) => row(d(k), t("studio.sessions.row_sub", { e, s }));
    return { kind: "site", tab: "clients", list: clientList(t, d, { stage: "saved", selected: d("client") }),
      main: `${head(t("studio.back.client", { name: first(d("client")) }), t("studio.sessions.title"), `${d("client")} · ${t("studio.review.range", { n: 10, from: d("from"), to: d("to") })}`)}
        <div class="ts-rows">${closed("s1", 2, 4)}${closed("s2", 4, 8)}</div>
        <div class="ts-session"><button type="button" class="listrow ts-row" aria-expanded="true"><div class="listrow__main"><div class="listrow__title">${esc(d("s3"))}</div><div class="listrow__sub">${esc(t("studio.sessions.row_sub", { e: 6, s: 12 }))}</div></div><span class="chevron ts-chev-down" aria-hidden="true"></span></button>
          ${set("legpress", "165 kg × 8, 7", 1)}${set("rdl", "70 kg × 8, 8", 2)}
          <div class="ts-set"><p class="ts-set__name">${esc(x.names.mpress)}</p><p class="ts-num ts-set__line">25 kg × 7, 6 · ${esc(t("studio.sessions.left", { n: 0 }))}</p><p class="ts-quote">${esc(d("note1"))}</p></div>
          ${set("pulldown", "50 kg × 8, 7", 1)}${set("pecdeck", "40 kg × 8, 8", 2)}${set("curl", "20 kg × 8, 6", 1)}</div>
        <div class="ts-rows">${closed("s4", 2, 4)}${closed("s5", 6, 12)}${closed("s6", 2, 4)}</div>` };
  } },
  { id: "adjust", slice: 6, title: "Adjust · the app's editor, the client's note on its exercise", build: (t, d) => ({
    kind: "editor", tab: "clients", list: clientList(t, d, { stage: "saved", selected: d("client") }), steps: ["day2"],
    forName: t("studio.editor.for", { name: d("client") }), note: { slot: "seed-ex-9", label: t("studio.adjust.note_label", { name: first(d("client")), date: d("noteDate") }), text: d("note1") },
  }) },
  { id: "adjust-exercise", slice: 6, title: "Adjust · the exercise sheet, with the note", build: (t, d) => ({
    kind: "editor", tab: "clients", list: clientList(t, d, { stage: "saved", selected: d("client") }), steps: ["day2", "sheet"],
    forName: t("studio.editor.for", { name: d("client") }), note: { slot: "seed-ex-9", sheet: true, label: t("studio.adjust.note_label", { name: first(d("client")), date: d("noteDate") }), text: d("note1") },
  }) },
  { id: "adjust-changed", slice: 6, title: "Adjust · after a real swap in the editor", build: (t, d, x) => ({
    kind: "editor", tab: "clients", list: clientList(t, d, { stage: "saved", selected: d("client") }), steps: ["day2", "swap"],
    forName: t("studio.editor.for", { name: d("client") }), changed: { slot: "seed-ex-9", tag: t("relay.update.tag.swapped"), was: x.names.mpress },
  }) },
  { id: "update-message", slice: 6, title: "Update · what changed and a message", build: (t, d, x) => {
    const name = first(d("client"));
    return { kind: "site", tab: "clients", list: clientList(t, d, { stage: "saved", selected: d("client") }),
      main: `${head(t("studio.back.client", { name }), t("studio.update.title", { name }), d("program"))}
        <p class="ts-strong">${esc(t("studio.update.count.one"))}</p>${diffRow(t, d, x)}
        ${field(t("studio.message_to", { name }), d("updMessage"), { area: true })}
        ${caption(t("studio.update.choice_note", { name }), "ts-gap")}`,
      foot: cta(t("studio.update.create")) + steel(t("program.editor.keep_editing")) };
  } },
  { id: "update-send", slice: 6, title: "Update · QR code and link", build: (t, d, x) => {
    const name = first(d("client"));
    return { kind: "site", tab: "clients", list: clientList(t, d, { stage: "updated", selected: d("client") }),
      main: `${head("", t("studio.update.title", { name }), d("program"), t("dialog.done"))}
        ${qrBlock(x.qr, t("studio.update.title", { name }))}${caption(t("studio.update.qr_hint", { name }), "ts-caption--center")}
        <p class="ts-strong ts-gap">${esc(t("relay.share.expiry", { date: d("expires") }))}</p>${caption(t("studio.update.next_sessions", { name }))}${linkLine("https://taurifer.com")}`,
      foot: steel(t("program.share_setup_copy")) + cta(t("program.share_setup_share")), footRow: true };
  } },
  { id: "update-unavailable", slice: 6, title: "Update · relay unavailable", build: (t, d, x) => {
    const name = first(d("client"));
    return { kind: "site", tab: "clients", list: clientList(t, d, { stage: "saved", selected: d("client") }),
      main: `${head(t("studio.back.client", { name }), t("studio.update.title", { name }), d("program"))}
        <p class="ts-warn" role="status">${esc(t("relay.send.unavailable"))}</p>${caption(t("relay.send.unavailable_hint"))}${caption(t("studio.update.unavailable_saved"))}
        <p class="ts-strong ts-gap">${esc(t("studio.update.count.one"))}</p>${diffRow(t, d, x)}`,
      foot: cta(t("relay.retry")) };
  } },
  { id: "client-updated", slice: 6, title: "Client · after sending the update (what this device knows)", build: (t, d, x) => ({
    kind: "site", tab: "clients", list: clientList(t, d, { stage: "updated", selected: d("client") }),
    main: review(t, d, x, { status: t("studio.status.update_link", { when: d("today"), date: d("expires") }),
      statusExtra: `${caption(`${t("studio.update.sent_changes.one")} · ${t("studio.update.next_sessions", { name: first(d("client")) })}`)}${link(t("studio.client.show_link"))}` }),
    foot: steel(t("studio.review.adjust")),
  }) },
];
