import { readFileSync } from "node:fs";
import { join } from "node:path";

const origin = "https://taurifer.com";
export const publicLandingLocales = {
  pt: {
    lang: "pt-BR",
    path: "/",
    title: "Taurifer — App de treino com progressão de carga sem conta",
    description: "Monte ou importe sua ficha de musculação, registre séries em segundos e saiba exatamente o peso e as repetições do próximo treino. Grátis, offline e sem conta.",
    kicker: "App de treino de musculação e progressão de carga",
  },
  en: {
    lang: "en",
    path: "/en/",
    title: "Taurifer — Free Progressive Overload Workout Tracker (PWA)",
    description: "Build or paste your strength program, log sets in seconds, and get clear next-session weight and rep targets with the reason explained. Free, offline, no account.",
    kicker: "Strength training & progressive overload tracker",
  },
};

const escapeHtml = (value) => value.replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]);

export function renderPublicLanding(root, language, { appShell } = {}) {
  const locale = publicLandingLocales[language];
  const copy = JSON.parse(readFileSync(join(root, `i18n-${language}.json`), "utf8"));
  const t = (key) => escapeHtml(copy[key]);
  const entry = (intent) => escapeHtml(`/?start=${intent}&lang=${language}`);
  const alternate = Object.values(publicLandingLocales).map(({ lang, path }) =>
    `  <link rel="alternate" hreflang="${lang}" href="${origin}${path}">`).join("\n");

  const shell = appShell ? renderAppTemplate(appShell) : "";

  return `<!doctype html>
<html lang="${locale.lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(locale.title)}</title>
  <meta name="description" content="${escapeHtml(locale.description)}">
  <link rel="canonical" href="${origin}${locale.path}">
${alternate}
  <link rel="alternate" hreflang="x-default" href="${origin}/">
  <link rel="stylesheet" href="/landing/public.css">
  <link rel="icon" href="/icons/icon.svg" type="image/svg+xml">
</head>
<body class="public-landing">
  <header>
    <a href="${locale.path}"><img src="/icons/icon.svg" alt="" width="28" height="28">Taurifer</a>
    <nav>
      <a href="/" lang="pt-BR" hreflang="pt-BR"${language === "pt" ? ' aria-current="page"' : ""}>Português</a>
      <a href="/en/" lang="en" hreflang="en"${language === "en" ? ' aria-current="page"' : ""}>English</a>
    </nav>
  </header>
  <main>
    <p class="kicker">${escapeHtml(locale.kicker)}</p>
    <h1>${t("landing.headline")}</h1>
    <p>${t("landing.hero.sub")}</p>
    <div class="actions">
      <a href="${entry("build")}">${t("landing.build")}</a>
      <a href="${entry("track")}">${t("landing.track")}</a>
    </div>
    <section>
      <h2>${t("landing.features.title")}</h2>
      <h3>${t("landing.features.progress.title")}</h3>
      <p>${t("landing.features.progress.text")}</p>
      <h3>${t("landing.features.program.title")}</h3>
      <p>${t("landing.features.program.text")}</p>
      <h3>${t("landing.features.share.title")}</h3>
      <p>${t("landing.features.share.text")}</p>
    </section>
    <section>
      <h2>${t("landing.data.title")}</h2>
      <ul>
        <li>${t("landing.hero.chip.free")}</li>
        <li>${t("landing.hero.chip.offline")}</li>
      </ul>
    </section>
  </main>
${shell}</body>
</html>
`;
}

function renderAppTemplate(document) {
  const [, head, body] = /<head>([\s\S]*?)<\/head>\s*<body>([\s\S]*?)<\/body>/.exec(document) || [];
  if (!head || !body) throw new Error("The app shell must have a head and body");
  const appHead = head.replace(/^\s*<(?:title>[^<]*<\/title|meta charset=[^>]+|meta name="(?:viewport|description)"[^>]+)>/gm, "");
  return `  <template id="app-shell">
    <template id="app-shell-head">${appHead}</template>
${body}
  </template>
  <script src="/landing/entry.js?v=831" defer></script>
`;
}
