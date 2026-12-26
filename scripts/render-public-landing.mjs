import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const origin = "https://taurifer.com";
/* Bumped with every edit to landing/public.css or landing/entry.js, together with its URL in sw.js. */
const PUBLIC_CSS_REVISION = 931;
const ENTRY_REVISION = 917;
/* The page opens on a night band in both appearances, so the browser's own bar joins it.
 * landing/entry.js gives the app its colour back. */
const NIGHT = "#141310";
/* The picture beside a shared link, one per language. tools/build-social-cards.mjs draws it from this page. */
export const SOCIAL_CARD = { width: 1200, height: 630 };
export const publicLandingLocales = {
  pt: {
    lang: "pt-BR",
    ogLocale: "pt_BR",
    path: "/",
    title: "Taurifer — App de treino com progressão de carga sem conta",
    description: "Monte ou importe sua ficha de musculação, registre séries em segundos e saiba exatamente o peso e as repetições do próximo treino. Grátis, offline e sem conta.",
    kicker: "App de treino de musculação e progressão de carga",
  },
  en: {
    lang: "en",
    ogLocale: "en_US",
    path: "/en/",
    title: "Taurifer — Free Progressive Overload Workout Tracker (PWA)",
    description: "Build or paste your strength program, log sets in seconds, and get clear next-session weight and rep targets with the reason explained. Free, offline, no account.",
    kicker: "Strength training & progressive overload tracker",
  },
};

const escapeHtml = (value) => value.replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]);

/* The page's example: three sets of Smith machine bench press at 60 kg, then the
 * session the engine asks for next, logged at the top of its range. Every load and
 * target below comes from the shipped engine, never from this file. */
const SMITH_BENCH = "1a05c6f170d88058a3a0c07e098a9605";
const REP_RANGE = { min: 8, max: 10 };
const SETS = 3;
const TARGET_RIR = 1;
const FIRST_SESSION = Array.from({ length: SETS }, () => [60, 10, 2]);
const TEST_SET = { guess: 11, did: 14 };
/* Authored example history, the same series the in-app landing's Progress tab draws. */
const TREND = [55, 57.5, 57.5, 60, 60, 62.5];
const BLOCK = { week: 4, weeks: 6, up: 14, lifts: 21 };

/* Owner-licensed illustrations (NOTICE.md) and the library movement each one shows. */
const ART = {
  pr_sm: SMITH_BENCH,
  pr_bb: "19f5c6f170d8808bb424e98de4472a7e",
  pr_db: "1a05c6f170d8803ba48ec1443eab5978",
  dl_bb: "1a35c6f170d880f7a755cd3780a63371",
  sq_bb: "1a25c6f170d8803d8231d083fdd65458",
  pup_bw: "1a15c6f170d880a6adc9fcb38e55b8a9",
  ip_db: "1a05c6f170d8806b911acf558c5af4f6",
  rw_cb: "1a15c6f170d88048b1ccfe9a74551d08",
  hg_bb: "1a35c6f170d880bebc64f4dce0d5f5f1",
  le_mc: "1a25c6f170d880c59f17ce7802758fc3",
  cu_ez: "1a15c6f170d8803a891bf223d4468a8a",
  sq_lp: "1a25c6f170d88079a926dde776766181",
  lr_db: "1a05c6f170d880e28b6bfbd0e217fcbc",
  rw_bb: "1a15c6f170d880f89beacd8c81156f2d",
  ht_bb: "1a35c6f170d88059b804ff16ff621a1c",
  tr_cb: "1a15c6f170d8801d9337dba3dcb34a88",
};
const WALL = [
  ["sq_bb", "pup_bw", "ip_db", "rw_cb", "hg_bb", "le_mc"],
  ["cu_ez", "sq_lp", "lr_db", "rw_bb", "ht_bb", "tr_cb"],
];

/** The engine's next target after `logged` ([load, reps, reps left] per set). */
function nextTarget({ engine, compiler, catalog, step }, logged) {
  const exercise = catalog.exercises.find(({ id }) => id === SMITH_BENCH);
  const definitions = exercise.exerciseMetrics.map((id) => {
    const source = catalog.uuidIndex[id];
    const mapped = source?.type === "exerciseMetric" ? compiler.metricDefinitionForName(source.name) : null;
    return mapped ? { id, sourceName: source.name, semantic: mapped.semantic, unit: mapped.unit } : null;
  }).filter(Boolean);
  const slotId = "public-landing", equipmentId = "public-landing-smith";
  const metricIds = [...exercise.exerciseMetrics];
  const loading = { loadingConvention: "external", bodyweightContributionEnabled: false, bodyweightKg: null, externalLoadMultiplier: 1 };
  const prescription = {
    id: `${slotId}:cycle-1:set-1`, slotId, exerciseId: SMITH_BENCH, setIndex: 1,
    metricType: "source_metrics@1", metricIds, metricDefinitions: definitions,
    targets: { reps: REP_RANGE }, rir: TARGET_RIR, status: "ready", loadingModel: { bodyweightCoefficient: 0 },
  };
  const sets = logged.map(([load, reps, rir], setIndex) => ({
    exerciseId: SMITH_BENCH, completed: true, setIndex, rir, equipmentId, loadingConvention: "external", metricIds,
    metricValues: definitions.map(({ id, semantic, unit }) => ({ metricId: id, value: semantic === "loadKg" ? load : semantic === "reps" ? reps : null, unit })),
    loadingContext: { ...loading, bodyweightCoefficient: 0 },
  }));
  const availableLoadsKg = Array.from({ length: Math.ceil(logged[0][0] / step) + 13 }, (_, index) => index * step);
  const [result] = engine.recommendSets([prescription], [{ sessionId: `${slotId}:history`, completed: true, sets }], [],
    { bySlotId: { [slotId]: { equipmentId, availableLoadsKg, ...loading } } }, { expandRepRange: true });
  if (result?.status !== "recommended" || !(result.targets.loadKg > logged[0][0])) {
    throw new Error(`The public landing's example no longer raises the load: ${JSON.stringify(result)}`);
  }
  return { load: result.targets.loadKg, reps: result.targets.reps };
}

let facts = null;
function landingFacts(root) {
  if (facts?.root === root) return facts;
  const require = createRequire(join(root, "index.html"));
  const { DEFAULTS, defaultProgramMeta } = require("./state-schema.js");
  const { EXERCISE_LIBRARY } = require("./exercises.js");
  const runtime = {
    engine: require("./progression-engine.js"), compiler: require("./program-compiler.js"),
    catalog: require("./assets/exercise-catalog.json"), step: DEFAULTS.minJump,
  };
  const today = nextTarget(runtime, FIRST_SESSION);
  const logged = Array.from({ length: SETS }, () => [today.load, REP_RANGE.max, 2]);
  facts = {
    root, today, logged, next: nextTarget(runtime, logged),
    library: new Map(EXERCISE_LIBRARY.map((exercise) => [exercise.id, exercise])),
    weeks: defaultProgramMeta([], { uid: () => "public-landing", now: () => "2026-01-01T00:00:00.000Z" }).mesocycleLengthWeeks,
  };
  return facts;
}

export function renderPublicLanding(root, language, { appShell } = {}) {
  const locale = publicLandingLocales[language];
  const copy = JSON.parse(readFileSync(join(root, `i18n-${language}.json`), "utf8"));
  const { today, logged, next, library, weeks } = landingFacts(root);
  /* A catalog template as markup: escaped text, with {names} filled by numbers (escaped)
     or by an app control's label in bold (`terms`). */
  const t = (key, values = {}, terms = {}) => {
    if (typeof copy[key] !== "string") throw new Error(`i18n-${language}.json has no ${key}`);
    return escapeHtml(copy[key]).replace(/\{(\w+)\}/g, (whole, name) =>
      name in terms ? `<b>${t(terms[name])}</b>` : name in values ? escapeHtml(String(values[name])) : whole);
  };
  const num = (value) => language === "pt" ? String(value).replace(".", ",") : String(value);
  const kg = (value) => `${num(value)} kg`;
  const count = (Math.floor(library.size / 100) * 100).toLocaleString(locale.lang);
  const name = (art) => {
    const exercise = library.get(ART[art]);
    if (!exercise) throw new Error(`The library no longer holds ${art} (${ART[art]})`);
    return escapeHtml((language === "pt" && exercise.namePt) || exercise.name);
  };
  const plate = (art, { eager = false, caption = false } = {}) => {
    const image = `<img src="/assets/exercises/${art}.webp" alt="${caption ? "" : name(art)}" width="768" height="768" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
    return `<figure class="plate">${image}${caption ? `<figcaption>${name(art)}</figcaption>` : ""}</figure>`;
  };
  const entry = (intent) => escapeHtml(`/?start=${intent}&lang=${language}`);
  const actions = (captions) => `<div class="actions">
          <a class="cta" href="${entry("build")}"><span>${t("landing.build")}${captions ? `<small>${t("landing.build.cap")}</small>` : ""}</span></a>
          <a class="cta cta--peer" href="${entry("track")}"><span>${t("landing.track")}${captions ? `<small>${t("landing.track.cap")}</small>` : ""}</span></a>
        </div>`;
  const alternate = Object.values(publicLandingLocales).map(({ lang, path }) =>
    `  <link rel="alternate" hreflang="${lang}" href="${origin}${path}">`).join("\n");

  const social = Object.values(publicLandingLocales).filter((other) => other !== locale)
    .map(({ ogLocale }) => `  <meta property="og:locale:alternate" content="${ogLocale}">`).join("\n");

  // The workout screen's own table: a header, then one row per set.
  const [[load, reps, rir]] = FIRST_SESSION;
  const before = `<small>${t("focus.prev_line", { load: num(load), reps, rir })}</small>`;
  const setRow = (index, values, state = "", note = before) =>
    `<div class="ledger__row${state}"><span class="ledger__set">${index}</span>${values.map((value) => `<span>${num(value)}</span>`).join("")}${note}</div>`;
  const setTable = (rows) => `<div class="ledger"><div class="ledger__head"><span>${t("log.set")}</span><span>kg</span><span>${t("log.reps")}</span><span>${t("focus.col.left")}</span></div>${rows.join("")}</div>`;
  const evidence = t("focus.evidence.target", { reps: today.reps, rir: TARGET_RIR });
  const meta = t("focus.exmeta.range", { sets: SETS, ...REP_RANGE, rmin: TARGET_RIR, rmax: TARGET_RIR }).replace(`${TARGET_RIR}–${TARGET_RIR}`, TARGET_RIR);
  const goUp = t("focus.cue.up", { load: num(today.load), unit: "kg" });
  const aim = t("focus.cue.reps", { reps: today.reps });
  const target = [today.load, today.reps, TARGET_RIR];

  const phoneLabel = `${name("pr_sm")}. ${goUp}, ${aim}.`;
  const phone = `<div class="phone" role="img" aria-label="${phoneLabel}"><div class="phone__screen" aria-hidden="true">
            <p class="phone__title">${name("pr_sm")}</p>
            <p class="segments"><i class="is-now"></i><i></i><i></i><i></i><i></i></p>
            <p class="phone__meta">${meta}</p>
            <p class="phone__cue">${goUp}</p>
            <p class="phone__aim">${aim}</p>
            <p class="phone__why">${evidence}</p>
            ${setTable([setRow(1, target, " is-now"), setRow(2, target), setRow(3, target)])}
            <p class="phone__log">${t("focus.shelf.log_set", { n: 1 })}</p>
          </div></div>`;

  const step = (visual, title, text, tone = "") => `<li class="step${tone}">
          <div class="step__screen" aria-hidden="true">${visual}</div>
          <h3>${title}</h3>
          <p>${text}</p>
        </li>`;
  const difference = TEST_SET.did - TEST_SET.guess;
  const steps = [
    step(`<p class="jump"><span>${num(load)} × ${reps}</span><b>${num(today.load)} × ${today.reps}</b></p><p class="step__note">${evidence}</p>`,
      t("landing.anim.ch1.title"), t("landing.anim.ch1.text")),
    step(`${setTable([setRow(`<i class="done"></i>`, logged[0], " is-done"), setRow(2, target, " is-now")])}<p class="phone__log">${t("focus.shelf.log_set", { n: 2 })}</p>`,
      t("landing.anim.ch2.title"), t("landing.demo.s3.text")),
    step(`<p class="rest"><span>${t("rest.inline.label")}</span><b>1:24</b></p><p class="rest__line"><i></i></p><p class="step__note">${t("log.set")} 2 · ${num(today.load)} × ${today.reps}</p>`,
      t("landing.anim.ch3.title"), `${t("landing.demo.s4.text")} ${t("landing.anim.prefilled")}`, " step--ink"),
    step(`<p class="guess"><span>${t("maxset.guessed")}<b>${TEST_SET.guess}</b></span><span>${t("maxset.did")}<b>${TEST_SET.did}</b></span></p><p class="reps">${Array.from({ length: TEST_SET.did }, (_, index) => `<i${index < TEST_SET.guess ? "" : ' class="is-over"'}></i>`).join("")}</p><p class="step__note">${t("maxset.result_more", { n: difference })}</p>`,
      t("landing.anim.ch5.title"), t("landing.anim.ch5.text")),
    step(`<p class="step__label">${t("landing.outcomes.next_label")}</p><p class="next">${t("landing.outcomes.target", { load: kg(next.load), reps: next.reps })}</p>`,
      t("landing.anim.ch4.title"), t("landing.demo.s7.text", {
        done_reps: logged[0][1], load: kg(today.load), sets: SETS, ...REP_RANGE, next_load: kg(next.load), next_reps: next.reps,
      }), " step--orange"),
  ].join("\n        ");

  const low = Math.min(...TREND), span = Math.max(...TREND) - low;
  const points = TREND.map((value, index) => [index / (TREND.length - 1) * 100, (value - low) / span * 100, value]);
  const chart = `<div class="chart" aria-hidden="true">
              <svg viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points="${points.map(([x, y]) => `${x},${100 - y}`).join(" ")}"/></svg>
              ${points.map(([x, y, value], index) => `<i style="left:${x}%;bottom:${y}%"${index === points.length - 1 ? ' class="is-record"' : ""}>${index && value === points[index - 1][2] ? "" : `<span>${num(value)}</span>`}</i>`).join("")}
            </div>`;
  const track = Array.from({ length: BLOCK.weeks }, (_, index) =>
    `<i${index < BLOCK.week - 1 ? ' class="is-done"' : index === BLOCK.week - 1 ? ' class="is-now"' : ""}></i>`).join("");
  const goals = ["muscle_growth", "strength", "balanced"].map((goal) => `<li>${t(`entry.goal.${goal}`)}</li>`).join("");
  const purposes = ["build_muscle", "muscle_strength", "strength_priority", "train_anywhere"]
    .map((purpose) => `<li>${t(`entry.catalogue.purpose.${purpose}`)}</li>`).join("");
  const answer = (question, body) => `<details><summary>${t(question)}</summary><div>${body}</div></details>`;

  const app = appShell ? splitAppShell(appShell) : null;

  return `<!doctype html>
<html lang="${locale.lang}">
<head>
  <meta charset="utf-8">
  ${app?.viewport || '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">'}
  <title>${escapeHtml(locale.title)}</title>
  <meta name="description" content="${escapeHtml(locale.description)}">
  <link rel="canonical" href="${origin}${locale.path}">
${alternate}
  <link rel="alternate" hreflang="x-default" href="${origin}/">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Taurifer">
  <meta property="og:url" content="${origin}${locale.path}">
  <meta property="og:title" content="${escapeHtml(locale.title)}">
  <meta property="og:description" content="${escapeHtml(locale.description)}">
  <meta property="og:locale" content="${locale.ogLocale}">
${social}
  <meta property="og:image" content="${origin}/assets/brand/social-${language}.png">
  <meta property="og:image:type" content="image/png">
  <meta property="og:image:width" content="${SOCIAL_CARD.width}">
  <meta property="og:image:height" content="${SOCIAL_CARD.height}">
  <meta property="og:image:alt" content="${t("landing.headline")} ${phoneLabel}">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="stylesheet" href="/landing/public.css?v=${PUBLIC_CSS_REVISION}">
${app?.metadata || `  <meta name="theme-color" content="${NIGHT}">
  <link rel="icon" href="/icons/icon.svg" type="image/svg+xml">
  <link rel="preload" href="/fonts/plexsans.woff2" as="font" type="font/woff2" crossorigin>`}
</head>
<body class="public-landing">
  <header class="top">
    <div class="wrap">
      <a class="brand" href="${locale.path}"><img src="/assets/brand/mark.png" alt="" width="32" height="32">Taurifer</a>
      <p class="top__about">${escapeHtml(locale.kicker)}</p>
      <a class="cta top__cta" href="${entry("build")}"><span>${t("landing.build")}</span></a>
      <nav>
        <a href="/" lang="pt-BR" hreflang="pt-BR"${language === "pt" ? ' aria-current="page"' : ""}>Português</a>
        <a href="/en/" lang="en" hreflang="en"${language === "en" ? ' aria-current="page"' : ""}>English</a>
      </nav>
    </div>
  </header>
  <main>
    <section class="hero night">
      <div class="wrap">
        <div class="hero__copy">
          <h1>${t("landing.headline")}</h1>
          <p class="lede">${t("landing.hero.sub")}</p>
          ${actions(true)}
          <ul class="chips">
            <li>${t("landing.hero.chip.free")}</li>
            <li>${t("landing.hero.chip.offline")}</li>
          </ul>
        </div>
        <div class="hero__stage">
          ${plate("pr_sm", { eager: true })}
          ${phone}
        </div>
      </div>
    </section>
    <div class="tour">
    <section class="proof">
      <div class="wrap">
        <div class="intro">
          <h2>${t("landing.demo.title")}</h2>
          <p>${t("landing.anim.sub")}</p>
        </div>
        <ol class="steps">
        ${steps}
        </ol>
      </div>
    </section>
    <section class="wall night">
      <div class="wrap intro">
        <h2>${t("landing.features.library.title", { count })}</h2>
        <p>${t("landing.features.library.text", { count })}</p>
      </div>
      ${WALL.map((row) => `<div class="wall__row">${row.map((art) => plate(art, { caption: true })).join("")}</div>`).join("\n      ")}
    </section>
    <section class="features">
      <div class="wrap">
        <h2>${t("landing.features.title")}</h2>
        <div class="feature">
          <div class="panel">
            <p class="panel__head"><span>${name("pr_bb")}</span><b>${kg(TREND.at(-1))}</b></p>
            ${chart}
            <p class="panel__foot"><span>${t("stats.row.since", { load: kg(low), n: TREND.length })}</span><b>+${kg(span)}</b></p>
            <p class="panel__block"><span>${t("review.week_of", { n: BLOCK.week, total: BLOCK.weeks })}</span><span class="segments" aria-hidden="true">${track}</span></p>
            <p class="panel__up">${t("stats.hero.up", { n: "\u0000", total: BLOCK.lifts }).replace("\u0000", `<b>${BLOCK.up}</b>`)}</p>
          </div>
          <div class="feature__text">
            <h3>${t("landing.features.progress.title")}</h3>
            <p>${t("landing.features.progress.text")}</p>
          </div>
        </div>
        <div class="feature feature--flip">
          <div class="swap">${plate("pr_bb", { caption: true })}${plate("pr_db", { caption: true })}</div>
          <div class="feature__text">
            <h3>${t("landing.features.program.title")}</h3>
            <p>${t("landing.features.program.text")}</p>
          </div>
        </div>
        <div class="asides">
          <div><h3>${t("landing.features.share.title")}</h3><p>${t("landing.features.share.text")}</p></div>
          <div><h3>${t("landing.features.gym.title")}</h3><p>${t("landing.features.gym.text")}</p></div>
        </div>
      </div>
    </section>
    <section class="ways">
      <div class="wrap"><h2>${t("landing.ways.title")}</h2></div>
      <div class="ways__grid">
        <div class="way way--orange">
          <h3>${t("landing.ways.written.title")}</h3>
          <p>${t("landing.ways.written.body", { weeks })}</p>
          <div class="way__show" aria-hidden="true"><p>${t("entry.goal.title")}</p><ul class="choices">${goals}</ul></div>
        </div>
        <div class="way">
          <h3>${t("landing.ways.browse.title")}</h3>
          <p>${t("landing.ways.browse.body")}</p>
          <div class="way__show" aria-hidden="true"><p>${t("entry.catalogue.title")}</p><ul class="programs">${purposes}</ul></div>
        </div>
        <div class="way way--ink">
          <h3>${t("landing.ways.own.title")}</h3>
          <p>${t("landing.ways.own.body")}</p>
          <div class="way__show message" aria-hidden="true"><p>${t("landing.ways.paste.coach")} <span>${t("landing.ways.paste.time")}</span></p><pre>${t("landing.ways.paste.message")}</pre></div>
        </div>
      </div>
    </section>
    <section class="faq">
      <div class="wrap split">
        <h2>${t("landing.faq.title")}</h2>
        <div>
          ${answer("landing.faq.free.q", `<p>${t("landing.faq.free.a")}</p>`)}
          ${answer("landing.faq.store.q", `<p>${t("landing.faq.store.intro")}</p><p><b>${t("landing.faq.store.ios")}</b></p><ol>${[1, 2, 3, 4].map((n) => `<li>${copy[`install.ios.step${n}`]}</li>`).join("")}</ol><p><b>${t("landing.faq.store.android")}</b></p><p>${copy["install.browser_instructions"]}</p>`)}
          ${answer("landing.faq.rir.q", `<p>${t("glossary.RIR")}</p>`)}
          ${answer("landing.faq.coach.q", `<p>${t("landing.faq.coach.a1", {}, { control: "program.share_setup" })}</p><p>${t("landing.faq.coach.a2")}</p>`)}
          ${answer("landing.faq.data.q", `<p>${t("landing.faq.data.a1")}</p><p>${t("landing.faq.data.a2", {}, { settings: "nav.settings", toggle: "settings.analytics.title" })}</p>`)}
        </div>
      </div>
    </section>
    <p class="dock"><a class="cta" href="${entry("build")}"><span>${t("landing.build")}</span></a></p>
    </div>
    <section class="data ink" id="data">
      <div class="wrap split">
        <h2>${t("landing.data.title")}</h2>
        <ul>
          ${[1, 2, 3].map((row) => `<li><h3>${t(`landing.data.row${row}.title`)}</h3><p>${t(`landing.data.row${row}.text`)}</p></li>`).join("\n          ")}
        </ul>
      </div>
    </section>
    <section class="close">
      <div class="wrap">
        <div>
          <h2>${t("landing.closing.title")}</h2>
          <p class="lede">${t("landing.closing.sub")}</p>
          ${actions(false)}
        </div>
        ${plate("dl_bb")}
      </div>
    </section>
  </main>
  <footer class="foot night">
    <div class="wrap">
      <p class="brand"><img src="/assets/brand/mark.png" alt="" width="32" height="32" loading="lazy">Taurifer</p>
      <p>${escapeHtml(locale.kicker)}</p>
      <a href="#data">${t("privacy.title")}</a>
    </div>
  </footer>
${app?.template || ""}</body>
</html>
`;
}

function splitAppShell(document) {
  const [, head, body] = /<head>([\s\S]*?)<\/head>\s*<body>([\s\S]*?)<\/body>/.exec(document) || [];
  const viewport = head?.match(/<meta name="viewport"[^>]+>/)?.[0];
  if (!viewport || !body) throw new Error("The app shell must have its original viewport and body");
  const resources = /<link rel="stylesheet"[^>]+>|<script\b[^>]*>[\s\S]*?<\/script>/g;
  const appHead = [...head.matchAll(resources)].map(([tag]) => tag).join("\n");
  const metadata = head.replace(resources, "").replace(/<!--[\s\S]*?-->/g, "")
    .replace(/(<meta name="theme-color" content=")[^"]+/, `$1${NIGHT}`)
    .replace(/<title>[^<]*<\/title>|<meta (?:charset=[^>]+|name="(?:viewport|description)"[^>]+)>/g, "")
    .split("\n").filter((line) => line.trim()).join("\n");
  return {
    viewport,
    metadata,
    template: `  <template id="app-shell">
    <template id="app-shell-head">${appHead}</template>
${body}
  </template>
  <script src="/landing/entry.js?v=${ENTRY_REVISION}" defer></script>
`,
  };
}
