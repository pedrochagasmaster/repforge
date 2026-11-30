# Taurifer Comprehensive SEO & Organic Growth Audit

**Audit Date:** 2026-11-30  
**Product:** Taurifer (`https://taurifer.com`, trainer companion `https://studio.taurifer.com`)  
**Product Stage:** Public alpha (pre-commercial, solo founder, rolling noncommercial alpha not yet started per [PRODUCT.md:38-39](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/PRODUCT.md#L38-L39))\
**Primary Market / Language:** Brazil (`pt-BR`)  
**Secondary Market / Language:** International English (`en`)  
**Audited Codebase Revision:** `origin/main` commit `fab95daf8` (verified byte-equivalent to live `https://taurifer.com` serving `styles.css?v=819`, `app.js?v=829`, `CACHE = "repforge-v829"`)  
**Companion Deliverable:** [Prioritized Implementation Roadmap & Architecture](taurifer-seo-roadmap-2026-11-30.md)

> **Checkout Note:** The local folder `/home/ubuntu/repforge` is currently on an older September 2026 commit (`cb629036f`, PR #289) that predates the current landing page, the 1,345-exercise catalog, and `studio.taurifer.com`. All source-code citations and line numbers in this audit reference `origin/main` (`fab95daf8`), which matches the live production deployment at `https://taurifer.com` and `https://studio.taurifer.com`.

---

## Step 0: Data Collection & Evidence Ledger

### Verified Data Sources Used

| Source | Access Status | Key Evidence Collected |
| --- | --- | --- |
| **Live Production Websites** (`taurifer.com`, `studio.taurifer.com`, `www.taurifer.com`, `taurifer.pages.dev`, `taurifer-studio.pages.dev`, `pedrochagasmaster.github.io/repforge/`) | **Verified live** (`curl`, `dig`, headless Chromium Playwright) | HTTP status codes, redirect chains, DNS records, security/cache headers, raw vs. JS-rendered DOM (`en-US` and `pt-BR`, JS on vs. JS off), exact resource waterfall, touch targets, and throttled Slow-4G + 4× CPU lab timings. |
| **Source Code Repository** (`origin/main` `fab95daf8`) | **Verified in full** | `index.html`, `app.js`, `styles.css`, `i18n.js`, `i18n-en.json`, `i18n-pt.json`, `sw.js`, `manifest.webmanifest`, `exercises.js`, `exercise-catalog.js`, `assets/exercise-catalog.json`, `telemetry.js`, `posthog-init.js`, `scripts/build-pages-dist.mjs`, `scripts/build-studio-dist.mjs`, `studio/*`, `NOTICE.md`, `PRODUCT.md`, `AGENTS.md`, `docs/*`. |
| **Cloudflare API & Web Analytics (RUM)** | **Verified read-only** (Zone settings, Pages project configs, 90-day RUM pageloads & Core Web Vitals; Zone HTTP Analytics and Bot Management endpoints returned HTTP authz 403/10000 for this token) | 90-day (`2026-09-02` to `2026-11-30`) RUM pageloads (`300` weighted events / `160` estimated visits on `taurifer.com`, `0` on zone auto-install tag for `studio.taurifer.com`) and **real field Core Web Vitals** (Mobile LCP p75 = `3,545 ms`, Desktop LCP p75 = `2,680 ms`, Desktop INP p75 = `608 ms`). |
| **GitHub API** (`pedrochagasmaster/repforge`) | **Verified read-only** | Confirmed legacy GitHub Pages is still active and public at `https://pedrochagasmaster.github.io/repforge/` (`status: built`, `cname: null`, `custom_404: false`); repo `description`, `homepage`, and `topics` are all empty. |
| **Live Search & Competitor Probes** | **Verified live** (`search_web` + direct HTTP probes of competitor domains) | Brand/indexation spot checks, live SERP composition for PT-BR and EN seed clusters, direct HTTP verification of competitor `robots.txt` and PT-BR web localization (`hevyapp.com`, `gravl.ai`, `boostcamp.app`, `alphaprogression.com`, `strengthlog.com`, `liftosaur.com`, `musclewiki.com`, `mfitpersonal.com.br`), and official Google/AI crawler documentation. |

### Unavailable Sources (Explicitly Scoped — Never Fabricated)

| Source | Status | Resulting Limitation |
| --- | --- | --- |
| **Google Search Console** | Unavailable | No verified impression, click, CTR, query, or "Crawled / Discovered – currently not indexed" data. |
| **Bing Webmaster Tools** | Unavailable | No Bing/Copilot indexation or crawl-error diagnostics. |
| **PostHog Query API** | Unavailable (repo `.env` holds write-only capture token; no personal query key) | Cannot query actual product activation, first-set completion, or retention cohorts; audited via `telemetry.js`, `posthog-init.js`, and `docs/measurement/*`. |
| **Google PageSpeed Insights API** | Unavailable (anonymous daily quota exhausted on shared IP) | Replaced with **real field Core Web Vitals from Cloudflare RUM** plus **local Chromium Slow-4G (1.6 Mbps / 150 ms RTT) + 4× CPU lab profiling** — clearly labeled as field vs. lab throughout. |
| **Cloudflare Zone HTTP / Bot Management API** | Unavailable (token lacks `zone.analytics.read` and `bot_management`) | Cannot inspect raw crawler hit logs or Cloudflare AI Labyrinth / Bot Fight Mode toggle state via API. |
| **Paid Keyword / Backlink Databases** (Ahrefs, Semrush, Google Ads Keyword Planner) | Unavailable | Exact monthly search volumes, KD scores, and referring-domain counts cannot be verified; see **Step 14**. |

### Baseline Traffic & Product Usage Separation (Cloudflare RUM, 90 Days: 2026-09-02 to 2026-11-30)

Cloudflare Web Analytics (`siteTag` attached to `taurifer.com`) uses adaptive sampling (counts reported in weighted multiples of 10):

- **Total 90-day weighted pageloads:** `300` (`160` visits), `100%` on `taurifer.com`.
- **Likely founder / internal / automated activity (excluded from organic signal):**
  - `120` pageloads (`0` new visits, self-referrer `taurifer.com`, BR, Android ChromeMobile) + `20` pageloads (`0` new visits, self-referrer `taurifer.com`, BR, iOS MobileSafari) — repeat reloads/PWA launches.
  - `110` direct visits (`60` iOS MobileSafari + `50` Android ChromeMobile, BR, empty referer) — largely founder/internal testing given [PRODUCT.md:38-39](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/PRODUCT.md#L38-L39) ("Today's real usage is the solo founder plus a rolling one-at-a-time noncommercial alpha that has not started").
  - `40` US desktop direct visits (`Edge/Windows` on `/`, `Chrome/Windows` on `/api/program-import/config`, `Chrome/Linux` on `/api/program-import`) — automated probes/ops checks.
- **Confirmed organic search signal:** **`10` weighted visits** (`BR / mobile / MobileSafari / iOS`, referer `www.google.com`, landing path `/`).
- **Product usage separation:** Per [PRODUCT.md:38-39](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/PRODUCT.md#L38-L39) and [docs/measurement/posthog-measurement-setup.md:28-32](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/docs/measurement/posthog-measurement-setup.md#L28-L32), there are **zero independently confirmed organic alpha users today**. Web hits in Cloudflare RUM must never be conflated with activated or retained lifters.

---

## Consolidated Audit Table (Sorted by Expected Business Impact)

| # | Pri | Category | Verified Issue or Opportunity | Supporting Evidence | Why It Matters | Exact Recommendation | Example URL | Source File & Line | Affected Pages / Templates | Expected Acquisition Impact | Impl. Effort | Confidence | Success Metric |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | **1** | International / Architecture | **Brazilian Portuguese (`pt-BR`) is 100% invisible to search engines (locale-adaptive JS-only swapping)** | Raw HTML hardcodes `<html lang="en">` and English text; `i18n.js` swaps to `pt-BR` only client-side via `navigator.language` on the exact same URL (`/`). Googlebot crawls from US IPs without `Accept-Language: pt-BR`, so Google indexes only English. Meanwhile, live probes show Hevy (`/pt/` 404), StrengthLog (`/pt/` 404), Liftosaur (`/pt/` 404), Alpha Progression (`/pt` 302→`/en/pt`), and Boostcamp (`/pt` canonical EN) have **no PT-BR web SEO**, and Gravl (`/pt`) uses European Portuguese (*"ginásio"*). | Taurifer's primary beachhead is Brazil ([PRODUCT.md:17-28](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/PRODUCT.md#L17-L28)), yet it cannot rank for a single Brazilian Portuguese query (*app de treino*, *progressão de carga*, *montar treino*) today. | Make `/` canonical Brazilian Portuguese (`<html lang="pt-BR">`) with static PT-BR HTML, and publish a dedicated static English mirror at `/en/` (`<html lang="en">`) with reciprocal `hreflang="pt-BR"`, `hreflang="en"`, and `hreflang="x-default"` tags plus a visible language toggle. Preserve client `localStorage` language choice inside the app. | `https://taurifer.com/` and `https://taurifer.com/en/` | [index.html:2](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/index.html#L2), [i18n.js:6126-6140](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/i18n.js#L6126-L6140), [app.js:27914](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/app.js#L27914) | 1 existing template (100% of public pages) | **Very High** — unlocks the entire primary Brazilian organic market where global competitors are absent | Medium | **High** | PT-BR non-branded impressions & clicks in GSC; `pt-BR` URL indexed for BR queries |
| 2 | **1** | Crawling & Rendering | **Raw HTML hides the entire landing page (`class="hidden"`, `role="dialog"`) behind a boot splash; non-JS crawlers see 95 chars of empty app UI** | Playwright JS-OFF crawl of `https://taurifer.com/` returns `visibleTextLen: 95` (`"Today TODAY'S SESSION Start workout..."`), `#firstRun` has `class="firstrun hidden" role="dialog" aria-modal="true"`, `#bootSplash` covers the viewport, and 16 `[data-landing-fill]` nodes are empty in raw HTML. | Google's two-wave rendering delays indexing/updates; Bing, social unfurlers (WhatsApp/Instagram/X), and live AI retrieval bots (`OAI-SearchBot`, `PerplexityBot`, `Claude-SearchBot`) frequently fail to execute 46 JS files and read only the 95-char empty app shell. | Render the public acquisition landing page as visible, semantic `<main>` HTML at first byte with all 16 `data-landing-fill` values pre-populated (generated deterministically from engine constants at repo build/sync time), removing `class="hidden"` and `role="dialog"` from the public landing surface. Keep `#bootSplash` solely for returning/installed app boots (`localStorage` check in inline `<head>`). | `https://taurifer.com/` | `index.html:70-71, 122-129, 709, 778-987` | 1 (100% of public pages) | **Very High** — makes Taurifer readable to all search engines, AI retrieval bots, and social previews | Medium | **High** | 100% of landing copy visible with JS disabled; rich URL previews in WhatsApp/LinkedIn/X; AI citation tests pass |
| 3 | **1** | Performance / CWV | **Landing page loads 59–62 requests (1.98 MB wire / 9.49 MB decoded) and trips the 12s `BOOT_STALL_MS` error screen on Slow-4G mobile** | Live Playwright resource audit: `/assets/exercise-catalog.json?v=067` (409 KB wire / **3.78 MB** decoded) is awaited unconditionally in [app.js:27915](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/app.js#L27915) before `releaseBootSplash()`; 46 unminified synchronous `<script>` tags total **4.63 MB** raw (`app.js` 1.94 MB); `styles.css` is **843 KB** raw render-blocking. Simulated Lighthouse Slow-4G + 4× CPU: **`bootReleasedMs = 16,211 ms`** (exceeds `BOOT_STALL_MS = 12,000 ms`, showing *"Taurifer didn't start"*!), **TBT = 4,402 ms**. Cloudflare RUM field data confirms **Mobile LCP p75 = 3,545 ms** (Needs Improvement) and **Desktop INP p75 = 608 ms** (Poor). | Brazilian lifters on mid-range Android phones and cellular connections hit an error screen or abandon before seeing the hero, destroying both conversion from organic clicks and Google Core Web Vitals signals. | (a) Stop awaiting `loadExerciseCatalog()` during landing-page boot (load on demand when entering onboarding/app, matching [exercise-catalog.js:1-3](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/exercise-catalog.js#L1-L3)). (b) Split lightweight landing CSS (~15–20 KB) from the 843 KB app stylesheet. (c) Defer/lazy-load the 46 app scripts for first-time landing visitors until they tap a CTA (while returning/installed users boot straight into the PWA). Target <100 KB cold transfer and <1.5 s Slow-4G LCP. | `https://taurifer.com/` | `index.html:36-37, 108, 1726-1778`, `app.js:70-73, 27915` | 1 (all first-time visits) | **Very High** — eliminates 12s mobile stall error and cuts bounce rate before CTA tap | Medium | **High** | Field Mobile LCP p75 < 2.0 s in Cloudflare RUM; Slow-4G lab LCP < 2.5 s; TBT < 200 ms; landing→onboarding CTR lift |
| 4 | **1** | Technical / Indexing | **Missing `robots.txt`, `sitemap.xml`, and `404.html` cause Cloudflare Pages SPA fallback to return `HTTP 200 text/html` (soft 404) for every nonexistent URL** | Live HTTP probes: `https://taurifer.com/robots.txt`, `/sitemap.xml`, `/nonexistent-test-path-404`, `/pt`, `/en`, and `studio.taurifer.com/robots.txt` all return `HTTP/2 200 text/html; charset=utf-8` serving `index.html`. Root cause: [scripts/build-pages-dist.mjs:22](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/scripts/build-pages-dist.mjs#L22) restricts `allowedExtension` to an extension allowlist that includes `.js`, `.json`, `.css`, and `.html` and excludes `.txt` and `.xml` and never copies `robots.txt`, `sitemap.xml`, or `404.html`. | Google treats HTML returned at `/robots.txt` as malformed/unreadable; arbitrary/broken URLs return 200 OK soft 404s that waste crawl budget and dilute canonical signals; there is no sitemap for URL discovery and no explicit AI-search vs. AI-training crawler policy. | Add static `robots.txt` (allowing `Googlebot`, `Bingbot`, `OAI-SearchBot`, `Claude-SearchBot`, `PerplexityBot`; optional `Disallow: /` for training crawlers `GPTBot`/`ClaudeBot`/`Google-Extended` per owner policy; `Sitemap: https://taurifer.com/sitemap.xml`), valid `sitemap.xml` with accurate `<lastmod>` & `xhtml:link` hreflang, and a real `404.html` (which makes Cloudflare Pages return true HTTP 404!). Update `scripts/build-pages-dist.mjs` and `scripts/build-studio-dist.mjs` allowlists. | `https://taurifer.com/robots.txt`, `https://taurifer.com/sitemap.xml`, `https://taurifer.com/nonexistent-test-path-404` | [scripts/build-pages-dist.mjs](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/scripts/build-pages-dist.mjs#L22-L66), [scripts/build-studio-dist.mjs:19](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/scripts/build-studio-dist.mjs#L19) | Site-wide (all unmatched paths + crawl control files) | **High** — foundational hygiene required before publishing any new acquisition URLs | Low | **High** | HTTP 200 `text/plain` on `/robots.txt`, `application/xml` on `/sitemap.xml`, HTTP 404 on unknown paths; 0 soft-404 errors in GSC |
| 5 | **1** | On-Page SEO | **Homepage `<title>` is bare `"Taurifer"`, `<meta description>` is a technical privacy note, and zero Open Graph / Twitter Card / canonical tags exist** | `index.html:8,13`: `<title>Taurifer</title>`, `<meta name="description" content="Taurifer keeps workout logs, drafts, and history on this device. Setup links share a program and selected settings.">`. Zero `og:*`, zero `twitter:*`, zero `<link rel="canonical">`. | The homepage title contains zero category keywords (*app de treino*, *musculação*, *progressão de carga*, *workout tracker*), the description fails to sell the product in SERPs, and WhatsApp/Instagram shares (critical in Brazil) render ugly blank previews. | Replace `<title>` and `<meta description>` with keyword-clear, product-truthful PT-BR (on `/`) and EN (on `/en/`) copy; add self-referencing `<link rel="canonical">`, reciprocal `hreflang`, full `og:*` + `twitter:card` metadata, and a crisp 1200×630 localized OG preview image (owner-approved per hard rule 19). | `https://taurifer.com/` | `index.html:8, 13` | 1 (and all future public templates) | **High** — directly improves SERP relevance, CTR, and WhatsApp/social sharing conversion | Low | **High** | Branded & non-branded CTR in GSC; rich card rendering in WhatsApp/Meta/X validators |
| 6 | **1** | Technical / Duplicate Host | **Legacy GitHub Pages deployment (`pedrochagasmaster.github.io/repforge/`) serves a live, indexable `HTTP 200` duplicate of `taurifer.com` with no `canonical` or `noindex`** | Live probe + GitHub API: `https://pedrochagasmaster.github.io/repforge/` returns `HTTP/2 200` with identical 5,137-char landing content, `canonical: null`, `robots: null`, `cname: null`, `has_pages: true`. Meanwhile `taurifer.pages.dev` is properly gated behind Cloudflare Access (`302`). | Split indexing / canonical dilution between `taurifer.com` and `pedrochagasmaster.github.io/repforge/`, plus stale or duplicate links in GitHub/web search. | Either disable legacy GitHub Pages (if no existing installs still rely on that origin — verify first per `AGENTS.md`!) **or**, if kept for legacy installs, inject `<link rel="canonical" href="https://taurifer.com/">` in `index.html` and serve an origin-conditional `noindex` or keep canonical pointed strictly to `https://taurifer.com/` (never break existing installs' `repforge` origin storage if active). Also set the GitHub repo `homepage` to `https://taurifer.com` and add a concise repo `description`. | `https://pedrochagasmaster.github.io/repforge/` | GitHub Pages repo setting (`pedrochagasmaster/repforge`), [index.html:3-14](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/index.html#L3-L14) | Entire duplicate host | **High** — consolidates authority onto `taurifer.com` | Low | **High** | `site:pedrochagasmaster.github.io/repforge` drops out of index; canonical resolves to `https://taurifer.com/` |
| 7 | **2** | Acquisition / Content Architecture | **Zero dedicated acquisition pages exist for Taurifer's highest-intent PT-BR commercial queries (program generator, progressive overload tracker, trainer handoff)** | `index.html` is the sole public URL (`taurifer.com/`). No pages exist for *montar treino de musculação / gerador de treino*, *progressão de carga / aplicativo de musculação*, or *app para personal trainer enviar treino* (even though `studio.taurifer.com` is shipped and intentionally `noindex`!). | A single homepage cannot cleanly match distinct commercial intents (lifter wanting a program built vs. lifter tracking progressive overload vs. personal trainer wanting to send programs via QR/link without paying R$100+/mo SaaS fees). | Build 3 high-intent static HTML acquisition pages in PT-BR (with EN mirrors): (1) `/gerador-de-treino/` (program generator), (2) `/progressao-de-carga/` (progressive overload & RIR tracker), (3) `/personal/` (public landing page for personal trainers introducing Taurifer Studio and linking to `https://studio.taurifer.com/`). | `https://taurifer.com/gerador-de-treino/`, `https://taurifer.com/personal/` | New static HTML files + `scripts/build-pages-dist.mjs` | 3 PT-BR + 3 EN static pages | **Very High** — directly targets bottom-of-funnel lifters and B2B2C trainer distribution | Medium | **High** | Non-branded organic visits, landing→app entry rate, and first-program activations per page |
| 8 | **2** | E-E-A-T & Trust | **Zero creator/organization identity, contact channel, standalone Privacy URL, or public scientific methodology on `taurifer.com`** | `taurifer.com` names no founder, company, or contact email (even though `pedroandrietta.com` already publicly describes Pedro Andrietta as Taurifer's creator!). Privacy exists only as an in-app modal (`#privacySheet`), footer `<a href="#firstRunData">` jumps to a 3-bullet section rather than full privacy disclosure, and Taurifer's strong PubMed-backed methodology (`docs/plan-047-science-source-ledger.md`) is hidden in private docs. Also `landing.faq.data.a1` mentions masked screen recordings while `privacy.telemetry.body` does not. | Fitness/training overlaps with YMYL health trust; Brazilian lifters already distrust non-store web apps (confirmed in `docs/evals/synthetic-panel-2026-11-21/`). Without a real creator, contact path, transparent science, and explicit Brazil CREF non-prescription disclaimer, both users and Google/AI systems treat the site as anonymous/low-trust. | Publish static `/sobre/` (About + founder identity + contact email + explicit CREF scope disclosure), `/privacidade/` (canonical standalone privacy & local-first explainer reconciling telemetry/replay wording), and `/metodologia/` (translating `docs/plan-047-science-source-ledger.md` + Capacity/RIR rules into clear public documentation with PubMed citations and last-updated dates). Link `pedroandrietta.com` ↔ `taurifer.com` via `sameAs`. | `https://taurifer.com/metodologia/`, `https://taurifer.com/privacidade/`, `https://taurifer.com/sobre/` | `index.html:1027, 1114-1160`, `i18n-en.json` / `i18n-pt.json`, `docs/plan-047-science-source-ledger.md` | 3 PT-BR + 3 EN trust/methodology pages | **High** — lifts conversion trust, E-E-A-T credibility, and AI search citation eligibility | Low–Medium | **High** | Higher landing→onboarding conversion; brand/methodology citations in AI search; zero privacy-copy contradictions |
| 9 | **2** | Product-Led SEO / Interactive Tools | **No standalone interactive PT-BR calculators leveraging Taurifer's existing deterministic engine (1RM/RIR & Weekly Training Volume)** | Live SERP audit shows Brazilian lifters actively search *calculadora de 1RM*, *calculadora RIR/RPE*, and *calculadora de volume de treino*, dominated by generic affiliate/blog pages (`welltrainer.com.br`, `arvo.guru`, `trainerconnect.com.br`) with weak UX and no handoff into a tracker. Taurifer already has `progression-engine.js`, `effort-calibration.js`, `exercise-metrics.js`, and fractional volume accounting. | Interactive, zero-login web utilities attract high-intent lifters, earn natural backlinks from Brazilian fitness creators/forums, and create a frictionless CTA into Taurifer's program generator/tracker. | Build 2 lightweight, zero-login static HTML + vanilla JS tools in PT-BR (plus EN): (1) `/ferramentas/calculadora-rir-carga/` (RIR & working-weight / progression estimator — respecting `CONTEXT.md` terminology by avoiding false "true max" promises), and (2) `/ferramentas/calculadora-volume-treino/` (weekly hard-set volume planner referencing Pelland et al. PMID 41343037). Each includes a direct CTA to build/track that setup in Taurifer. | `https://taurifer.com/ferramentas/calculadora-rir-carga/` | New static pages reusing pure math helpers (no app shell boot) | 2 PT-BR + 2 EN tool pages | **High** — repeatable mid-to-bottom-funnel acquisition + natural backlink magnet | Medium | **Medium–High** | Organic visits to tools, tool completion rate, tool→app entry conversion, referring domains |
| 10 | **2** | Performance / PWA | **Service worker (`sw.js`) precaches 203 entries (17.74 MB raw / ~6.58 MB wire) including 38 duplicate versioned+unversioned files (5.11 MB raw waste)** | [sw.js:2-44](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/sw.js#L2-L44) lists both `./app.js` and `./app.js?v=829` (1.94 MB × 2), `./styles.css` and `./styles.css?v=819`, `./i18n.js` and `./i18n.js?v=819`, `./exercises.js` and `./exercises.js?v=797`, etc. (38 duplicate pairs = **5.11 MB raw / ~1.27 MB transfer wasted**), plus all 96 `.webp` exercise illustrations (2.93 MB) atomically on first install. | Wastes mobile data on first landing visit, competes for bandwidth/CPU during initial page interaction, slows PWA installation on 3G/4G connections in Brazil, and increases atomic install failure risk ([sw.js:123-127](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/sw.js#L123-L127) deletes entire cache if any required asset fails). | Remove duplicate unversioned entries from `sw.js` `ASSETS` (only cache the exact `?v=` URLs referenced by `index.html`, or alias unversioned requests in `fetch`), defer SW registration until after landing page idle/CTA (or keep lightweight), and evaluate caching exercise `.webp` illustrations lazily on demand rather than blocking atomic install. | `https://taurifer.com/sw.js` | `sw.js:2-44, 108-128` | Site-wide PWA install | **Medium–High** — cuts first-visit background transfer by >50% and improves mobile install reliability | Low–Medium | **High** | SW precache size reduced from ~6.6 MB to <2.5 MB; zero duplicate fetches in DevTools Network |
| 11 | **2** | Structured Data | **Zero JSON-LD structured data on `taurifer.com`** | Live Playwright DOM crawl confirms `jsonLd: []`. No `Organization`, `WebSite`, `WebApplication`/`SoftwareApplication`, or `BreadcrumbList` markup exists. | Search engines and AI answer engines lack machine-readable entity, category (`HealthApplication`), platform (`Web, iOS, Android`), pricing (`R$ 0` free core), and author/brand graph signals. | Add validated JSON-LD (`Organization` + `WebSite` + `WebApplication` on `/` and `/en/`; `BreadcrumbList` on subpages; `Article`/`TechArticle` on `/metodologia/`). Strictly omit invented `aggregateRating`, `review`, or `FAQPage` (Google removed standard FAQ rich results). | `https://taurifer.com/` | [index.html:3-37](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/index.html#L3-L37) (and new static templates) | All public pages | **Medium** — strengthens entity understanding, rich-result eligibility (`SoftwareApplication`), and AI citations | Low | **High** | 0 errors/warnings in Google Rich Results Test & Schema Markup Validator |
| 12 | **2** | On-Page / HTML Semantics | **Six `<h1>` elements in one HTML document (`index.html`), 5 hidden in app views, plus public landing wrapped in `role="dialog"`** | Raw HTML & Playwright crawl show `<h1>` at L370 (`Add exercises`), L398 (`Exercise`), L416 (`Review the exercises`), L436 (`Settings`), L662 (`Build a program`), and L729 (`Walk into the gym...`). On PT-BR, L662 (`#onbEditorTitle`) remained untranslated `"Build a program"`. | Confuses heading hierarchy for crawlers and screen readers; wrapping the entire landing page in `role="dialog" aria-modal="true"` signals a transient modal overlay rather than primary document `<main>` content. | Use a single `<h1>` per public page inside `<main>` (change app sub-view headings to `<h2>` or mount them inside dedicated app mode). Fix missing `data-i18n` on `#onbEditorTitle`. | `https://taurifer.com/` | `index.html:370, 398, 416, 436, 662, 709, 729` | 1 (`index.html`) | **Medium** — cleaner topical signal and WCAG 2.2 AA heading semantics | Low | **High** | Exactly 1 `<h1>` inside `<main>` per public URL |
| 13 | **2** | Internal Linking | **Entire `index.html` contains only ONE `<a href>` link (`#firstRunData`), zero crawlable navigation, and zero links between `taurifer.com` and `studio.taurifer.com`** | Live DOM audit: `links: [{href: "#firstRunData", text: "Privacy"}]`. All CTAs, tabs, and utility actions are `<button>` elements. Footer Privacy link jumps to `#firstRunData` instead of `#privacySheet` or `/privacidade/`. | Crawlers cannot discover any secondary pages, language variants, tools, methodology, or trainer info through links. Zero internal PageRank flow. | Add a clean, minimal public header/footer navigation on acquisition pages only (never cluttering the in-gym mobile workout shell!) with `<a href>` links to Language switch (`PT` / `EN`), Program Generator, Progressive Overload, Calculators, Methodology, Personal Trainers (`/personal/`), Privacy (`/privacidade/`), and About (`/sobre/`). | `https://taurifer.com/` | `index.html:713-725, 1021-1029` | All public acquisition pages | **High** (enabler for all new pages) | Low | **High** | All strategic pages ≤2 clicks from `/`, ≥3 incoming internal links, 0 orphan pages |
| 14 | **2** | Competitive Acquisition | **High-intent PT-BR comparison queries (*alternativas ao Hevy*, *alternativas ao Strong*, *Hevy vs ...*) have almost zero localized PT-BR competitor pages** | Live SERP audit shows PT-BR queries for *alternativas ao Hevy/Strong* are answered mostly by Reddit threads and thin English-translated affiliate blogs (`ellim.app`, `arrowfitnessapp.com`, `gymnoteplus.com`). Taurifer has clear, truthful differentiators: deterministic next-set load/rep targets with explained rationale, no account required, offline-first, free core without Hevy's 4-routine cap or Strong's 3-routine cap — while honestly noting no cloud sync, no social feed, and no native app store listing yet. | Users searching for alternatives to Hevy/Strong are already proven strength loggers experiencing paywall/feature friction — the highest-LTV, highest-activation cohort possible. | Publish 2 transparent, evidence-based PT-BR comparison pages (and EN equivalents): `/comparativo/taurifer-vs-hevy/` and `/comparativo/taurifer-vs-strong/`. Explicitly state comparison methodology, test date, verified free-tier limits, where Hevy/Strong win (social feed, Apple Watch/Wear OS, cloud sync, native store), and where Taurifer wins (deterministic progression + RIR calibration, local-first privacy, free core). | `https://taurifer.com/comparativo/taurifer-vs-hevy/` | New static HTML pages | 2 PT-BR + 2 EN pages | **High** — bottom-of-funnel switching intent with strong conversion probability | Low–Medium | **Medium–High** | Rankings & clicks for `[hevy/strong] alternativa`, page→app activation rate |
| 15 | **2** | Measurement & Attribution | **Organic acquisition funnel is completely blind between search click and product activation (PostHog drops referrers/UTMs and has no landing-page slug property)** | `posthog-init.js:61,68` disables `$pageview` (`capture_pageview: false`) and strips query params (`get_current_url: origin + pathname`). [telemetry.js:158-160](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/telemetry.js#L158-L160) records `landing_viewed` and `landing_action`, but carries no coarse acquisition source (`organic_search` / `direct` / `referral` / `social`) or entry landing page slug. | Without connecting search clicks → landing page → `onboarding_started` → `program_activated` → `session_completed`, Taurifer cannot tell which SEO pages generate real returning lifters vs. empty visits. | Keep PostHog's strict privacy model (`person_profiles: "never"`, closed enum schema, no raw URLs/PII) and add two closed-enum optional properties to `landing_viewed` / `app_boot` (owner-approved): `entry_surface` (allowlisted static page slugs) and `referrer_class` (`search_google`, `search_bing`, `search_other`, `ai_search`, `social`, `direct`, `other`), derived client-side from `document.referrer` hostname + optional `sessionStorage` handoff from static pages. Pair with GSC + Bing Webmaster Tools + Cloudflare Web Analytics. | `https://taurifer.com/` | [telemetry.js:158-160](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/telemetry.js#L158-L160), `posthog-init.js:61, 68` | All acquisition pages + app boot | **High** (decision-making multiplier — prevents wasting effort on low-converting traffic) | Low | **High** | Full 10-stage funnel visibility segmented by `entry_surface`, `referrer_class`, and `language` |
| 16 | **3** | Technical / DNS | **`www.taurifer.com` does not resolve (NXDOMAIN) and Cloudflare zone HSTS / `always_use_https` are disabled** | `dig www.taurifer.com` returns empty; `curl https://www.taurifer.com` fails with `Could not resolve host`. Cloudflare API zone settings show `always_use_https = off`, `security_header.strict_transport_security.enabled = False`. (`http://taurifer.com` currently 301-redirects to `https://taurifer.com/` via Pages, but HSTS is absent.) | Users, journalists, or trainers typing or linking to `www.taurifer.com` hit a hard browser DNS error (losing backlink equity and referrals). Missing HSTS leaves an unnecessary HTTP→HTTPS hop on repeat visits. | Add a proxied `www` CNAME/AAAA record in Cloudflare DNS with a Cloudflare Bulk/Single Redirect Rule (`301` `https://www.taurifer.com/*` → `https://taurifer.com/$1`). Enable `Always Use HTTPS` and conservative HSTS (`max-age=31536000; includeSubDomains` after verifying all subdomains use HTTPS). | `https://www.taurifer.com/` | Cloudflare DNS & Zone Settings (zone `taurifer.com`) | Domain-wide | **Medium** — recovers mistyped visits and broken external `www` backlinks | Low | **High** | `http(s)://www.taurifer.com/*` returns single-hop `301` to `https://taurifer.com/*`; HSTS header present |
| 17 | **3** | Performance / Caching | **Versioned static assets (`?v=819`, `?v=829`) and fonts ship `Cache-Control: public, max-age=14400, must-revalidate` (4h), and `exercise-catalog.json?v=067` ships `max-age=0`** | Live `curl -I` probes: `/styles.css?v=819`, `/app.js?v=829`, `/fonts/plexsans.woff2`, `/assets/exercises/sq_bb.webp` all return `cache-control: public, max-age=14400, must-revalidate` (`cf-cache-status: REVALIDATED`), matching Cloudflare zone `browser_cache_ttl = 14400`. `/assets/exercise-catalog.json?v=067` returns `max-age=0, must-revalidate` (`cf-cache-status: DYNAMIC`). Cloudflare `early_hints = off`. | Repeat browser visits and crawlers re-validate immutable versioned assets every 4 hours, and the 409 KB JSON catalog isn't even edge-cached (`DYNAMIC`). | Add a Cloudflare Pages `_headers` file (copied by `scripts/build-pages-dist.mjs`) setting `Cache-Control: public, max-age=0, must-revalidate` on mutable assets with stable URLs, including fonts, exercise media, brand images, and runtimes. Consider a separate Cloudflare cache rule for versioned assets only after confirming the version changes with the bytes and the cache key includes it. Keep `max-age=0, must-revalidate` on HTML and `sw.js` (note: live `/sw.js` currently returns `max-age=14400` — it should be `max-age=0, must-revalidate` so PWA updates propagate promptly!). Enable Cloudflare Early Hints. | `https://taurifer.com/sw.js`, `https://taurifer.com/assets/exercise-catalog.json?v=067` | Cloudflare Pages `_headers` (new), [scripts/build-pages-dist.mjs:22](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/scripts/build-pages-dist.mjs#L22), Cloudflare zone settings | All static assets | **Medium** — faster repeat loads, lower origin/edge latency, faster SW updates | Low | **High** | `cf-cache-status: HIT` on static/JSON assets; `max-age=0` on `/sw.js` and HTML |
| 18 | **3** | Performance / UX | **`studio.taurifer.com` exhibits Poor CLS (`0.281`) and lacks `X-Robots-Tag` on `taurifer-studio.pages.dev`** | Playwright lab test on `https://studio.taurifer.com/` measured `cls: 0.28125` (Poor, >0.25) because `<section id="studio" hidden>` starts empty until 26 synchronous scripts (`916 KB` wire / `5.85 MB` decoded) paint the layout. Also `https://taurifer-studio.pages.dev/` returns `200 OK` without Cloudflare Access (relying solely on `<meta name="robots" content="noindex">`). | Even though `studio.taurifer.com` is rightly `noindex` as an app workspace, poor CLS hurts first-impression polish for personal trainers evaluating Taurifer Studio; exposing `taurifer-studio.pages.dev` without Access or `X-Robots-Tag: noindex` is inconsistent with `taurifer.pages.dev`. | Reserve initial layout height / render a clean static skeleton or immediate hero shell in `studio/index.html` to push CLS < 0.05; add `X-Robots-Tag: noindex` via `_headers` on `taurifer-studio.pages.dev` (or protect preview host with Cloudflare Access like `taurifer.pages.dev`). | `https://studio.taurifer.com/`, `https://taurifer-studio.pages.dev/` | [studio/index.html:1-35](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/studio/index.html#L1-L35), `scripts/build-studio-dist.mjs` | 1 (`studio.taurifer.com`) | **Low–Medium** — protects trainer conversion quality & preview hygiene | Low | **High** | Lab CLS < 0.05 on `studio.taurifer.com`; `taurifer-studio.pages.dev` gated or `X-Robots-Tag: noindex` |
| 19 | **3** | Programmatic SEO / Templates | **Curated PT-BR workout split / template pages (Upper/Lower, PPL, Full Body, Home — 2 to 6 days) backed by Taurifer's real generator families** | [docs/business-product-thesis.md:20-23](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/docs/business-product-thesis.md#L20-L23) & `telemetry.js:86,177` confirm Taurifer ships original, versioned program families (`growth`, `balanced`, `strength`, `home`, 2–6 days/week) and 13 split shapes. In Brazil, *divisão de treino*, *treino ABC*, *treino upper lower*, *treino full body 3x*, *treino em casa com halteres* have strong recurring demand currently served by static blog posts (`hipertrofia.org`) with no interactive tracker handoff. | Converts lifters searching for a structured workout split directly into Taurifer's generator or ready-made setup link (`#setup=v4...`) so they start training immediately. | Launch a small, high-quality curated hub (`/programas/` — 6 to 8 flagship PT-BR pages covering 2–6 day splits & Home training), each presenting full rationale, weekly muscle-volume breakdown from Taurifer's engine, progression rules, and a 1-tap **"Abrir e personalizar no Taurifer"** CTA. Strictly avoid thin permutations. | `https://taurifer.com/programas/upper-lower-4-dias/` | New static HTML pages + `shared-setup.js` deep link | 6–8 PT-BR pages (later EN) | **High** (90-day horizon) | Medium | **Medium–High** | Rankings for PT-BR split queries; setup-link / generator activation rate |
| 20 | **3** | E-E-A-T / Consistency | **Minor trust & factual discrepancies across copy and docs (`privacy.telemetry.body` vs. `landing.faq.data.a1`, `PRODUCT.md` "270 movements" vs. live "1,300+ exercises", untranslated PT `#onbEditorTitle`)** | Verified in source: (1) `landing.faq.data.a1` explicitly discloses *"screen recordings with all content masked"*, whereas `privacy.telemetry.body` omits session recordings and mentions only *"coarse product funnels"* (`i18n-en.json`, `i18n-pt.json`). (2) [PRODUCT.md:59](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/PRODUCT.md#L59) still says *"270 movements"* while [index.html:885](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/index.html#L885) and `exercises.js` have `1,345` exercises. (3) [index.html:662](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/index.html#L662) `#onbEditorTitle` lacks `data-i18n` and renders English `"Build a program"` on PT-BR. (4) [docs/backlog.md:16](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/docs/backlog.md#L16) shows ~1,217 of 1,345 exercises still lack owner-approved Portuguese names. | Inconsistent privacy disclosures undermine trust with privacy-conscious users; English leaks in PT-BR hurt perceived product quality in Brazil. | Reconcile `privacy.telemetry.body` (EN & PT) so it discloses masked session recordings consistently with `landing.faq.data.a1` (owner approval required); add `data-i18n` to `#onbEditorTitle`; keep public claims strictly accurate (e.g., do not advertise "1,300+ exercises in Portuguese" until `#315` PT review completes). | `https://taurifer.com/` | `index.html:662, 885, 974`, `i18n-en.json`, `i18n-pt.json`, [docs/backlog.md:16](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/docs/backlog.md#L16) | 1 (`index.html` + i18n) | **Medium** — preserves brand credibility and PT-BR polish | Low | **High** | Zero copy contradictions across Landing, Privacy, and Settings; 0 English leaks on PT-BR landing |
| 21 | **3** | Off-Page / AI Search | **Near-zero third-party web citations & entity footprint (only `pedroandrietta.com` and GitHub repo, with empty GitHub metadata)** | Live brand search `"Taurifer"` returns only `taurifer.com` and `pedroandrietta.com`. GitHub API confirms `pedrochagasmaster/repforge` has `description: null`, `homepage: null`, `topics: []`. AI search summaries for *"best free workout tracker"*, *"workout tracker without account"*, and *"alternativas ao Hevy"* cite Reddit, Garage Gym Reviews, GitHub, and indie app directories — Taurifer appears in **zero** non-branded AI answers today. | Both Google's authority signals and AI answer engines (ChatGPT Search, Perplexity, Google AI Overviews, Claude) rely heavily on corroborating third-party mentions, clear entity definitions, and community discussions to recommend a product. | (a) Populate `pedrochagasmaster/repforge` GitHub `homepage` (`https://taurifer.com`), description, and topics. (b) Link `pedroandrietta.com` case study to `taurifer.com` with descriptive anchor text. (c) After alpha opens ([docs/backlog.md:99](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/docs/backlog.md#L99)), earn genuine, non-spammy mentions via Brazilian fitness communities (r/Maromba, r/fitness, TabNews, indie PWA showcases), creator/personal trainer field tests (Plan 086 slice 7), and original data/methodology posts. | `https://github.com/pedrochagasmaster/repforge` | GitHub repo metadata + off-site distribution | External footprint | **High** (compounding over 3–12 months) | Low–Medium | **High** | Branded search volume, referring domains, appearance in AI answers for local-first/BR workout tracker queries |
| 22 | **4** | Programmatic SEO (Gated) | **Exercise library SEO (1,345 catalog movements) is currently BLOCKED by PT-BR coverage, legal provenance review, and media licensing** | Verified across 3 sources: (1) [docs/backlog.md:16](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/docs/backlog.md#L16) — only **128 of 1,345** exercises have published owner-approved PT-BR names (~1,217 pending). (2) [scripts/build-pages-dist.mjs:13-14](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/scripts/build-pages-dist.mjs#L13-L14) explicitly warns the runtime exercise catalog needs separate legal/provenance review. (3) [NOTICE.md:44-58](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/NOTICE.md#L44-L58) restricts Gym visual's 701 matched stills/GIFs to 180×180 with mandatory `© Gym visual` attribution; 644 exercises have no media at all. | Publishing 1,345 unreviewed/English-mixed/no-media exercise pages would trigger Google's scaled-content-abuse / thin-content penalties, expose legal/licensing risk, and damage brand trust in Brazil. | **DO NOT build a 1,345-page exercise directory now.** Gate any public exercise library strictly on: (1) legal provenance sign-off, (2) completed `#315` PT-BR name approval, and (3) media licensing confirmation for public web pages. Once cleared, pilot **only the 128 core generator movements** in PT-BR with Taurifer's unique biomechanical + progression-role data (joint actions, stability, ROM, recommended rep/RIR roles). | N/A (gated — future `https://taurifer.com/exercicios/[slug]/`) | [scripts/build-pages-dist.mjs:13-14](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/scripts/build-pages-dist.mjs#L13-L14), [NOTICE.md:44-58](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/NOTICE.md#L44-L58), [docs/backlog.md:16](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/docs/backlog.md#L16), `exercises.js` | 0 today (128 gated pilot) | **Medium–High** (Longer-term only) | High | **High** (that gating prevents a major mistake) | Gate checklist 100% cleared before first 128 pages ship |
| 23 | **4** | Performance / Images | **`assets/brand/paste-review-*.webp` lacks descriptive `alt` text (`alt=""`), and 393 exercise GIFs total 36.96 MB in `dist/`** | [index.html:866](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/index.html#L866): `<img class="firstrun-shot" ... src="assets/brand/paste-review-en-light.webp" alt="">`. [scripts/build-pages-dist.mjs:45](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/scripts/build-pages-dist.mjs#L45) copies all 393 animated GIFs (**36.96 MB**) into `dist/` (they are loaded on demand, not precached in `sw.js`, which is good, though GIF is heavy vs. animated WebP/MP4 — note [NOTICE.md:53](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/NOTICE.md#L53) requires keeping Gym visual files byte-for-byte at 180×180!). | Empty `alt=""` on an informative product screenshot removes image-search context and screen-reader meaning. (Note: do NOT convert Gym visual GIFs to WebP/MP4 without new permission because [NOTICE.md:53](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/NOTICE.md#L53) mandates keeping them byte-for-byte!) | Add localized descriptive `alt` text (`data-i18n-alt`) to the paste-review screenshot on the landing page (and any future product screenshots on static pages). Respect [NOTICE.md:53](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/NOTICE.md#L53) by leaving Gym visual GIFs untouched until/unless terms allow modern video formats. | `https://taurifer.com/` | [index.html:866](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/index.html#L866), [NOTICE.md:53](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/NOTICE.md#L53), [scripts/build-pages-dist.mjs:45](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/scripts/build-pages-dist.mjs#L45) | 1 (and future screenshot images) | **Low** — accessibility & image SEO polish | Low | **High** | Localized descriptive `alt` on all informative screenshots |
| 24 | **4** | Crawling / Public Share Links | **Shared setup links (`#setup=v4...`) and trainer relay links (`#r=...`) are correctly non-indexable — ensure future share features keep private payloads unindexed** | Verified in `docs/contracts/setup-links.md`, `docs/contracts/trainer-loop.md`, and [app.js:27218-27270](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/app.js#L27218-L27270): both `#setup=` and `#r=` live in URL fragments (never sent to server, never indexed by Google) and are scrubbed via `history.replaceState`. | Preserves Taurifer's constitutional privacy rule: user-shared programs and trainer handoffs must NEVER leak into search indexes. | Keep `#setup=` and `#r=` strictly in fragments and non-indexable. Only create indexable public program pages for **Taurifer-authored, curated template programs** (Item #19), never from user/trainer private links. | `https://taurifer.com/#setup=...` | `docs/contracts/setup-links.md`, [app.js:27218-27270](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/app.js#L27218-L27270) | 0 issues today (guardrail) | **Protective** (privacy & index-hygiene safeguard) | None | **High** | Zero user-shared or relay URLs ever indexed |

---

## Step 1: Product Positioning and Strategic Pages

### What Taurifer Actually Is (Grounded in `PRODUCT.md` & `docs/business-product-thesis.md`)
Taurifer is a **progression-first, local-first mobile PWA for strength and hypertrophy training** built around one clear proposition: *"Give me the right program — and make every session tell me what comes next."*

Its genuine, non-fabricated differentiators today:
1. **Deterministic next-set targets with explained reasoning ("Why this weight"):** Uses Capacity (`reps + RIR`) and per-lift effort calibration (including optional test sets, explicitly excluded on barbell squat/bench/deadlift for safety) rather than passive logging or opaque "AI hype".
2. **Complete free core, zero account, offline-first:** Program creation/templates/free-form paste import, logging, double-progression targets, rest timer, progress/volume audit, and JSON/CSV/plain-text export work without sign-up or internet after first load.
3. **Zero gamification ("quiet training partner"):** No streaks, badges, points, social feed bloat, or motivational fluff.
4. **Encrypted, account-free Trainer Loop (`studio.taurifer.com` + `relay.taurifer.com`):** Personal trainers can manage clients locally, send programs via 7-day encrypted QR/link, receive lifter-initiated training updates, and send in-place program updates without a SaaS subscription or cloud account.

**Honest Current Weaknesses (Must Not Be Papered Over):**
- Pre-alpha (`0` independent users, `0` testimonials, `0` app store presence).
- Not in Google Play or Apple App Store (synthetic panel in `docs/evals/synthetic-panel-2026-11-21/` flagged this as a major trust hurdle in Brazil).
- No automatic cloud sync or multi-device sync; no Hevy/Strong CSV history importer yet ([docs/backlog.md:20](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/docs/backlog.md#L20)).
- Only 128 of 1,345 exercises currently have approved Portuguese names ([docs/backlog.md:16](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/docs/backlog.md#L16)).
- Prescribing training is regulated by CREF in Brazil ([PRODUCT.md:92-95](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/PRODUCT.md#L92-L95)), so public copy must never call Taurifer a "personal trainer" or "coach".

### Strategic Page-Type Evaluation Matrix

| Page Type | Exists Today? | Should Be Indexed? | Intended Audience & Search Intent | Acquisition Contribution | Differentiated Value Possible? | Implementation Cost & Dependencies | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Product Homepage (`/` PT-BR & `/en/` EN)** | Partially (`/` exists as JS-hidden EN dialog; `/en/` does not) | **Yes** | Lifters searching brand or broad category (*app de treino*, *aplicativo de musculação*, *workout tracker*) — Navigational / Commercial | **Core** — primary brand & category entry | **High** — live interactive progression proof, no-account local-first clarity | **Medium** — decouple static HTML landing from PWA boot + add `/en/` | **BUILD IMMEDIATELY** |
| **Workout Program Generator Page (`/gerador-de-treino/`)** | No (generator is buried inside JS onboarding) | **Yes** | Lifters wanting a structured program (*montar treino de musculação*, *gerador de treino*) — Transactional / Commercial | **Very High** — matches Taurifer's #1 entry path (generator-first per ADR 0010) | **High** — explains how Taurifer builds 2–6 day programs around equipment/goals and lets users start in 1 tap with no signup | **Low–Medium** — static HTML page linking directly into generator flow | **BUILD IN 30 DAYS** |
| **Progressive Overload & Strength Tracker Page (`/progressao-de-carga/`)** | No | **Yes** | Intermediate lifters frustrated with spreadsheets/passive loggers (*app progressão de carga*, *diário de treino musculação*) — Commercial | **Very High** — highest-retention user profile | **Very High** — showcases deterministic Capacity logic, "Why this weight", and RIR calibration | **Low–Medium** — static HTML with real app screenshots + methodology link | **BUILD IN 30 DAYS** |
| **Personal Trainer & Coach Acquisition Page (`/personal/`)** | No (`studio.taurifer.com` is `noindex` app workspace) | **Yes** (the landing page, NOT `studio.taurifer.com` itself) | Brazilian personal trainers & coaches (*app para personal trainer grátis*, *enviar treino para aluno*) — Commercial / B2B2C | **Very High** — 1 trainer distributes Taurifer to 10–40 lifters (B2B2C flywheel) | **Very High** — free, zero-account, encrypted QR/link handoff + update diffing without R$100+/mo SaaS lock-in | **Low** — static HTML page linking to `https://studio.taurifer.com/` (wait until relay creates are live for public trainers) | **BUILD IN 30–60 DAYS** |
| **Methodology / Science & Trust Pages (`/metodologia/`, `/privacidade/`, `/sobre/`)** | No (Privacy is an in-app sheet; Science is in private `docs/`) | **Yes** | Evidence-based lifters, skeptics evaluating PWA privacy, journalists, AI search engines — Informational / Trust | **High (indirect + conversion)** — lifts trust & AI citations | **Very High** — directly publishes `plan-047-science-source-ledger.md` PubMed citations & honest local-first architecture | **Low** — content already written in repo docs; needs owner copy review | **BUILD IN 30 DAYS** |
| **Competitor Comparison Pages (`/comparativo/taurifer-vs-hevy/`, `vs-strong/`)** | No | **Yes** | Active loggers hitting Hevy/Strong paywalls or wanting progression intelligence (*alternativas ao Hevy*, *alternativas ao Strong*) — Commercial Investigation | **Very High** — proven lifters with active habit | **High** — brutally honest side-by-side matrix (including where Hevy/Strong win) | **Low** — 2 static HTML pages with verified feature/pricing audit | **BUILD IN 30–60 DAYS** |
| **Interactive Training Calculators (`/ferramentas/calculadora-rir-carga/`, `/calculadora-volume-treino/`)** | No | **Yes** | Lifters calculating working loads, RIR, or weekly hypertrophy set volume — Informational / Tool | **High** — captures mid-funnel lifters + earns backlinks | **High** — uses Taurifer's real progression/volume rules instead of generic static tables | **Medium** — static HTML + tiny vanilla JS (<25 KB), zero login | **BUILD IN 60–90 DAYS** |
| **Curated Workout Program Templates (`/programas/upper-lower-4-dias/`, etc.)** | No (templates live inside JS onboarding) | **Yes** (curated 6–8 pages only) | Lifters searching splits (*treino upper lower 4 dias*, *treino PPL*, *treino full body 3x*, *treino em casa*) — Commercial / Informational | **High** — 1-tap launch into Taurifer via `#setup=` link | **High** — real executable programs with weekly muscle volume + progression built in | **Medium** — 6–8 curated static pages using existing engine families | **BUILD IN 60–90 DAYS** |
| **Exercise Library (`/exercicios/[slug]/`)** | No (in-app search only) | **Deferred / Gated** | Lifters searching single movements (*supino inclinado com halteres*) — Top-of-funnel Informational | **Medium (lower activation per visit)** — high volume, lower immediate app conversion | **Blocked today** — ~1,217/1,345 missing PT names, pending catalog legal review, 644 missing media, Gym visual 180×180 restrictions | **High** — legal clearance + `#315` PT review + media audit | **DEFER (LONGER TERM; PILOT 128 ONLY AFTER GATES)** |
| **Dedicated Feature Pages (Rest Timer, CSV Export, Offline)** | No | **No (for now)** | Narrow feature queries | **Low** — easily cannibalized or thin at alpha stage | **Low** as standalone pages; better integrated into `/progressao-de-carga/` and `/` | Low | **SKIP FOR NOW** |
| **Educational Blog / Articles** | No | **Selective only** | Broad fitness queries (*o que é RIR*, *como fazer progressão de carga*) | **Low–Medium** unless tied tightly to product concepts | **Medium** — only worth publishing 2–3 deep pillar guides explaining RIR, double progression, and training blocks | High ongoing editorial cost | **SKIP GENERIC BLOGGING; PUBLISH 2–3 PILLARS LATER** |
| **Publicly Shared User Programs (`#setup=`, `#r=`)** | Exists in URL fragments | **NO (NEVER)** | Recipient of a private link | N/A (direct/WhatsApp viral loop, not SEO) | Indexing would violate user privacy & create duplicate spam | N/A | **KEEP STRICTLY NON-INDEXABLE** |

*Note:* Application screens (`Today`, `Progress`, `History`, `Profile`, `Settings`, `Onboarding`, `studio.taurifer.com` client workspace) are **functional application interfaces**, never SEO landing pages.

---

## Step 2: Crawling, Indexing, and PWA Architecture

### 1. Indexability Audit of Public Properties

| Property / URL | Live HTTP Status | Content-Type | Canonical | Meta Robots | Indexable Today? | Diagnosis |
| --- | --- | --- | --- | --- | --- | --- |
| `https://taurifer.com/` | `200` | `text/html; charset=utf-8` | **Missing** | None (indexable) | **Yes (English only, JS-dependent)** | Primary domain; raw HTML hides landing content & serves EN only. |
| `http://taurifer.com/` | `301` → `https://taurifer.com/` | `text/html` | — | — | Redirects cleanly | Single-hop 301 works, though zone `always_use_https` is `off` and HSTS is disabled. |
| `http(s)://www.taurifer.com/` | **DNS NXDOMAIN** | — | — | — | **Broken** | No DNS record exists for `www.taurifer.com`. |
| `https://taurifer.com/robots.txt` | **`200`** | **`text/html; charset=utf-8`** | Missing | None | **BROKEN (serves `index.html`)** | [scripts/build-pages-dist.mjs:22](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/scripts/build-pages-dist.mjs#L22) blocks `.txt`; CF Pages SPA fallback serves HTML. |
| `https://taurifer.com/sitemap.xml` | **`200`** | **`text/html; charset=utf-8`** | Missing | None | **BROKEN (serves `index.html`)** | [scripts/build-pages-dist.mjs:22](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/scripts/build-pages-dist.mjs#L22) blocks `.xml`; CF Pages SPA fallback serves HTML. |
| `https://taurifer.com/nonexistent-test-path-404` | **`200`** | **`text/html; charset=utf-8`** | Missing | None | **SOFT 404 (serves `index.html`)** | Missing `404.html` triggers Cloudflare Pages automatic SPA fallback on every unknown path (including `/pt`, `/en`, typos). |
| `https://studio.taurifer.com/` | `200` | `text/html; charset=utf-8` | Missing | `noindex` ([studio/index.html:6](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/studio/index.html#L6)) | **No (Intentional)** | Correctly `noindex` as a private local-first trainer workspace; still needs `robots.txt` and `404.html` (both currently return `200 text/html`). |
| `https://taurifer.pages.dev/` | `302` → Cloudflare Access login | `text/html` | — | — | **No (Protected)** | Properly gated behind Cloudflare Access (`super-art-77e3.cloudflareaccess.com`). Good! |
| `https://taurifer-studio.pages.dev/` | `200` | `text/html; charset=utf-8` | Missing | `noindex` | **No (meta noindex only)** | Not behind Cloudflare Access; add `X-Robots-Tag: noindex` or Access protection. |
| `https://pedrochagasmaster.github.io/repforge/` | **`200`** | `text/html; charset=utf-8` | **Missing** | **None (indexable!)** | **YES — DUPLICATE DEPLOYMENT** | Legacy GitHub Pages (`has_pages: true`, `cname: null`) serves an exact duplicate of `taurifer.com` with zero canonical or `noindex`. |

**Proportion of strategic public pages cleanly indexable today:** **0% in Brazilian Portuguese** (primary market) and **partially 1 page in English** (heavily impaired by JS-only reveal, missing canonical, and duplicate GitHub Pages host).

### 2. Raw HTML vs. Rendered HTML Comparison (`https://taurifer.com/`)

Verified directly via Playwright Chromium (JS disabled vs. JS enabled, `en-US` and `pt-BR`):

| Metric | Raw HTML (JS OFF) | Rendered DOM (EN, JS ON) | Rendered DOM (PT-BR, JS ON) |
| --- | --- | --- | --- |
| `<html lang>` | `en` ([index.html:2](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/index.html#L2)) | `en` | `pt-BR` (changed via [i18n.js:6140](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/i18n.js#L6140)) |
| `<title>` | `Taurifer` | `Taurifer` | `Taurifer` (unchanged) |
| Visible text length | **`95` characters** | `5,137` characters | ~5,400 characters |
| Visible text snippet | `"Today TODAY'S SESSION Start workout Change day THIS WEEK UP NEXT Today Progress History Program"` | `"Taurifer Privacy Walk into the gym knowing exactly what to do..."` | `"Taurifer Privacidade Chegue na academia sabendo exatamente o que fazer..."` |
| `#firstRun` visibility | `display: none` (`class="firstrun hidden"`, `role="dialog"`) | Visible (`role="dialog" aria-modal="true"`) | Visible (`role="dialog" aria-modal="true"`) |
| Empty `[data-landing-fill]` nodes | **16 empty nodes** (hero data, ch4, test-result, all 4 judgment-check items, 3 "ways" bodies, 5 FAQ answers!) | 0 empty | 0 empty |
| Visible `<h1>` count | **0 visible** (6 `<h1>` tags exist in hidden DOM views!) | 1 visible (`#firstRunHeadline`), 5 hidden | 1 visible (`#firstRunHeadline`), 5 hidden (`#onbEditorTitle` still English!) |
| Crawlable `<a href>` links | **1** (`#firstRunData`) | **1** (`#firstRunData`) | **1** (`#firstRunData`) |
| Canonical / Hreflang / OG / JSON-LD | All **missing** | All **missing** | All **missing** |

### 3. Why Locale-Adaptive JS Swapping Breaks Brazilian Portuguese Indexing
Per official **Google Search Central documentation on Managing Multi-Regional and Multilingual Sites / Locale-Adaptive Pages**:
- Googlebot crawls predominantly from US IP addresses and **does not send `Accept-Language` headers** by default.
- Taurifer detects Portuguese exclusively via `navigator.language` inside [i18n.js:6126-6132](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/i18n.js#L6126-L6132) (`detectLang()`) after JS loads, on the exact same URL (`https://taurifer.com/`).
- Consequence: Googlebot never sees `pt-BR` content on `taurifer.com/`. Even Google's geo-distributed crawling is unreliable for client-side `navigator.language` branching without separate crawlable URLs and reciprocal `hreflang`.

### 4. Service Worker & Cloudflare Analysis
- **Service Worker (`sw.js`):** Search crawlers (including Googlebot's Web Rendering Service) generally do not persist service worker caches across crawls, so `sw.js` does not block Googlebot rendering — **however**, [sw.js:2-44](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/sw.js#L2-L44) precaches 203 entries (~17.74 MB raw / 6.58 MB wire, including 38 duplicate versioned+unversioned files) on first visit, and `sw.js` itself is served with `Cache-Control: public, max-age=14400, must-revalidate` instead of `max-age=0, must-revalidate`, delaying SW release updates by up to 4 hours. Also [sw.js:194-213](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/sw.js#L194-L213) intercepts all `navigate` requests as app shell — once static acquisition pages (`/gerador-de-treino/`, `/en/`, `/metodologia/`, etc.) are added, `sw.js` must **not** overwrite those pages with cached `/` (`index.html`) when offline unless explicitly intended, and must ignore non-app marketing routes cleanly.
- **Cloudflare Configuration (`taurifer.com` zone):**
  - Positive: HTTP/2 (`on`), HTTP/3 (`on`), Brotli (`on`), `rocket_loader` (`off`), `security_level = medium` (does not aggressively challenge Googlebot/Bingbot).
  - Gaps: `always_use_https = off`, HSTS disabled (`strict_transport_security.enabled = False`), `early_hints = off`, `email_obfuscation = on` (minor risk if a plain `mailto:` contact link is added later — Cloudflare injects a decode script), `browser_cache_ttl = 14400` applied uniformly across versioned assets and `sw.js`.
  - Unverified via API: Bot Management / AI Scrapers blocking toggle returned authz error `10000` — the owner must verify in Cloudflare Dashboard (**Security → Bots**) that *"Block AI Scrapers and Crawlers"* is **not** silently blocking `OAI-SearchBot`, `PerplexityBot`, or `Claude-SearchBot`.

### 5. `robots.txt` Policy: AI Search vs. AI Training Crawlers
Verified against current official documentation (OpenAI, Anthropic, Perplexity, Google Search Central, Bing):
- **Allow search & live retrieval/citation crawlers:** `Googlebot`, `Bingbot`, `OAI-SearchBot`, `ChatGPT-User`, `Claude-SearchBot`, `Claude-User`, `PerplexityBot`, `Applebot`.
- **Optional opt-out of foundation-model training (owner decision):** `GPTBot`, `ClaudeBot`, `Google-Extended`, `Applebot-Extended`, `CCBot`. Blocking `GPTBot` does **not** remove a site from ChatGPT Search (`OAI-SearchBot`); blocking `Google-Extended` does **not** remove a site from Google Search or Google AI Overviews (`Googlebot`).
- **Always disallow non-public endpoints:** `/api/`, `/v1/`. (URL fragments `#setup=` and `#r=` are never sent to servers or crawled anyway.)
- **Include Sitemap directive:** `Sitemap: https://taurifer.com/sitemap.xml`.

### 6. Architecture Comparison: Solving Discoverability Without Breaking the PWA

| Option | Solves Raw HTML + PT-BR + CWV? | Preserves Zero-Build / No-Root-Deps PWA? | Maintenance Cost | Verdict |
| --- | --- | --- | --- | --- |
| **1. Static HTML Acquisition Pages + Progressive Enhancement (Recommended)** | **Yes — 100%** | **Yes — 100%** (plain HTML + tiny shared landing CSS/JS copied by `scripts/build-pages-dist.mjs`; PWA stays untouched at `/` or lazy-booted) | **Very Low** | **RECOMMENDED** — least complex, zero framework lock-in, sub-second LCP |
| **2. Build-time Prerendering (Playwright snapshot of SPA)** | Partially (still ships 1.98 MB JS payload & brittle hydration) | Mostly (requires headless browser in CF Pages build) | Medium–High | **Rejected** — slows CF Pages builds and doesn't fix the 9.49 MB cold payload |
| **3. Static Site Generator (Astro / Eleventy / Hugo)** | Yes | **Violates** `AGENTS.md` ("no build step, no package manager, no root deps") | Medium | **Rejected for Phase 1** — overkill for 10–15 static acquisition pages |
| **4. Server-Side Rendering (Next.js / Cloudflare Workers SSR)** | Yes | **Violates** Phase 1 static PWA architecture | High | **Rejected** — massive unnecessary complexity and maintenance cost |

---

## Step 3: Internal Linking Audit

### Current State (Verified)
- **Total crawlable `<a href>` links on `https://taurifer.com/`:** **1** ([index.html:1027](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/index.html#L1027): `<a href="#firstRunData" id="firstRunFooterPrivacy">Privacy</a>`).
- **Broken / redirect / parameterized internal links:** `0` (because there are no inter-page links at all!).
- **Misleading / suboptimal anchor behavior:** Clicking `"Privacy"` in the header (`#firstRunPrivacy`, a `<button>`) opens the full `#privacySheet` modal, whereas clicking `"Privacy"` in the footer (`<a href="#firstRunData">`) only scrolls up to the 3-bullet `#firstRunData` section — two identical labels leading to two different destinations.
- **Orphan / disconnected properties:** `https://studio.taurifer.com/` is live, yet `taurifer.com` has **zero** links to it (or to a public `/personal/` page introducing it).
- **Crawl depth & incoming links:** Not measurable across multiple pages yet because only 1 public URL exists; once the proposed Phase 1 architecture ships, every strategic page must sit **≤2 clicks from `/`** and receive **≥3 contextual/navigational incoming links**.

### Concrete Contextual Linking Recommendations (For Proposed Acquisition Pages)

Keep these strictly on **public acquisition pages** (never inject SEO links into the in-gym mobile workout screens `#log`, `#workoutShell`, `#stats`, `#history`, `#program`):

1. **From `/` (PT-BR Homepage — "Três jeitos de começar" section) → `/gerador-de-treino/`:**
   - *PT-BR sentence:* `Responda poucas perguntas sobre seus objetivos, dias disponíveis e equipamentos no nosso [gerador de treino de musculação](/gerador-de-treino/) e comece com uma ficha pronta para editar.`
   - *EN equivalent (`/en/` → `/en/workout-generator/`):* `Answer a few questions about your goal, schedule, and equipment in our [strength training program generator](/en/workout-generator/) and start with an editable plan.`
2. **From `/` (PT-BR Homepage — "Veja na prática" / "O Taurifer confere sua percepção" section) → `/progressao-de-carga/` and `/metodologia/`:**
   - *PT-BR sentence:* `Entenda como o [controle de progressão de carga com RIR](/progressao-de-carga/) calcula sua próxima série, ou leia as referências científicas na nossa [metodologia de treinamento](/metodologia/).`
   - *EN equivalent:* `See how [RIR-based progressive overload tracking](/en/progressive-overload/) calculates your next set, or read the peer-reviewed references in our [training methodology](/en/methodology/).`
3. **From `/` (PT-BR Homepage — FAQ "Meu personal pode me enviar um treino?") → `/personal/`:**
   - *PT-BR sentence:* `Se você é profissional de Educação Física, conheça o [Taurifer para personal trainers](/personal/) e envie fichas por QR code ou link criptografado sem assinatura.`
   - *EN equivalent:* `If you coach lifters in person, see [Taurifer for personal trainers](/en/trainers/) to send programs by QR code or encrypted link with no account.`
4. **From `/ferramentas/calculadora-rir-carga/` → `/progressao-de-carga/` and `/`:**
   - *PT-BR sentence:* `Em vez de recalcular cargas na mão toda semana, acompanhe cada série com [progressão de carga automática no Taurifer](/progressao-de-carga/) — grátis e sem cadastro.`
5. **From `/comparativo/taurifer-vs-hevy/` → `/privacidade/` and `/gerador-de-treino/`:**
   - *PT-BR sentence:* `Diferente de apps baseados em nuvem, seus dados ficam no seu celular — veja todos os detalhes na página de [privacidade e arquitetura local-first](/privacidade/), ou teste o [gerador de treino gratuito](/gerador-de-treino/).`

---

## Step 4: On-Page SEO, Template by Template

### Audit of Existing Templates

#### Template 1: Current Homepage (`https://taurifer.com/`, `index.html`)
- **Title tag ([index.html:13](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/index.html#L13)):** `Taurifer` (8 chars) — **Critically under-optimized**: zero category context, zero PT-BR/EN localization.
- **Meta description ([index.html:8](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/index.html#L8)):** `"Taurifer keeps workout logs, drafts, and history on this device. Setup links share a program and selected settings."` (115 chars) — **Poorly targeted**: reads like an internal privacy spec; omits strength training, progressive overload, program building, and free/no-account value. (In PT-BR JS runtime, it swaps to `"O Taurifer mantém suas sessões, rascunhos e histórico neste dispositivo..."`, which crawlers never see.)
- **H1 & Heading hierarchy ([index.html:370-996](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/index.html#L370-L996)):** 6 `<h1>` tags in the same HTML document; 5 belong to hidden app views. Within `#firstRun` itself, the heading outline (`h1` → `h2` → `h3`) is actually logical once decoupled from the app DOM!
- **Canonical / Hreflang / OG / Twitter:** All **absent**.
- **Image optimization & alt text:** `assets/brand/mark.png` (13.5 KB PNG, 192×192) is fine (`alt=""` decorative beside wordmark); `assets/brand/paste-review-en-light.webp` (51.3 KB WebP, 780×1242) has `loading="lazy"` and explicit `width`/`height`, but empty `alt=""` ([index.html:866](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/index.html#L866)).

#### Homepage 9-Point Product Communication Audit (`#firstRun` as rendered today)

| Criterion | Communicated Today? | Verified Evidence & Gap |
| --- | --- | --- |
| 1. What the product is | **Partially** | Hero explains logging sets and getting next-session weights/reps, but never plainly names the category (*app de treino de musculação / strength training workout tracker*) in `<title>` or `<h1>`. |
| 2. Who it is for | **Weakly** | Implicitly gym lifters ("Walk into the gym"), does not explicitly name hypertrophy/strength lifters or personal trainers (only buried in FAQ #4). |
| 3. What users can accomplish | **Yes (strong)** | Interactive 5-chapter proof + 3 ways to start + 5 feature tabs clearly show build/browse/paste, logging, rest timer, progress, weekly muscle sets, and export. |
| 4. Why it differs from conventional trackers | **Yes (strong)** | Strong line: *"A spreadsheet only stores numbers; Taurifer tells you what to do with them"* + *"checks your judgment, not just your numbers"* (effort calibration). |
| 5. Whether it is free to start | **Yes** | Hero chip (`Free to build and log`) + FAQ #1 (`Is it free?`). |
| 6. How users can begin training | **Yes (strong)** | Two clear peer CTAs (`Build my program` / `Track my current program`). |
| 7. Whether installation is required | **Yes** | FAQ #2 (`Do I need an app store? No. Taurifer opens in the browser...`) — worth surfacing even higher as a quiet line near hero since Brazilian users expect Play Store/App Store. |
| 8. How local-first privacy works | **Yes (very strong)** | Dedicated ink band (`Your history stays on your phone`) + FAQ #5 + `#privacySheet` (just reconcile masked session recording wording between FAQ #5 and Privacy sheet). |
| 9. Features genuinely available today | **Yes (truthful)** | Copy honors brand rules: no fake Pro paywall claims, no invented AI coach, no fake testimonials. (Only watch `#315`: avoid implying all 1,300+ exercises are already translated into PT-BR.) |

#### Template 2: Taurifer Studio (`https://studio.taurifer.com/`, `studio/index.html`)
- Correctly marked `<meta name="robots" content="noindex">` and `<meta name="referrer" content="no-referrer">` ([studio/index.html:6-7](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/studio/index.html#L6-L7)).
- Should **remain `noindex`** (it is a local-first workspace app for trainers, not a public landing page). Instead, create an indexable `/personal/` (and `/en/trainers/`) page on `taurifer.com` that explains Taurifer Studio and links to `https://studio.taurifer.com/`.

---

### Exact Replacement Copy & Blueprints for Strategic Public Pages

> **Owner Copy Gate (Hard Rule 19 & Brand Guide):** All user-facing EN/PT strings require owner approval before shipping, must stay neutral (no bull/calf/forge/Latin, no "coach" claims, no gamification, no unshipped features), and are validated in Portuguese first.

#### 1. Homepage — PT-BR (`https://taurifer.com/`) & EN (`https://taurifer.com/en/`)
- **Primary search intent:** Commercial / Navigational — lifters looking for a free workout/strength tracker with progressive overload.
- **Primary target keyword:** PT-BR: `app de treino de musculação` (secondary: `aplicativo de musculação`, `progressão de carga`, `diário de treino gratuito`) | EN: `progressive overload workout tracker` (secondary: `free workout tracker no account`, `strength training tracker`).
- **Recommended `<title>`:**
  - **PT-BR (59 chars):** `Taurifer — App de treino com progressão de carga sem conta`
  - **EN (59 chars):** `Taurifer — Free Progressive Overload Workout Tracker (PWA)`
- **Recommended `<meta description>`:**
  - **PT-BR (154 chars):** `Monte ou importe sua ficha de musculação, registre séries em segundos e saiba exatamente o peso e as repetições do próximo treino. Grátis, offline e sem conta.`
  - **EN (155 chars):** `Build or paste your strength program, log sets in seconds, and get clear next-session weight and rep targets with the reason explained. Free, offline, no account.`
- **Recommended `<h1>`:** Keep owner-approved ethos headline (`Chegue na academia sabendo exatamente o que fazer.` / `Walk into the gym knowing exactly what to do.`), and add a subtle category kicker above it (`App de treino de musculação e progressão de carga` / `Strength training & progressive overload tracker`) so users and crawlers immediately parse the category without breaking Brand Guide L-3!
- **Heading structure:** `<h1>` Hero → `<h2>` Veja na prática → `<h2>` O Taurifer confere sua percepção de esforço → `<h2>` Três jeitos de começar seu treino (`<h3>` × 3) → `<h2>` Feito para o jeito que você treina → `<h2>` Seu histórico fica no seu celular (`<h3>` × 3) → `<h2>` Perguntas frequentes → `<h2>` Comece de onde você está.
- **Primary CTA:** `Montar meu treino` / `Acompanhar meu treino atual` (and EN equivalents).
- **Internal links:** Footer & contextual links to `/gerador-de-treino/`, `/progressao-de-carga/`, `/personal/`, `/metodologia/`, `/privacidade/`, `/sobre/`, `/en/`.

#### 2. Workout Program Generator (`https://taurifer.com/gerador-de-treino/` & `/en/workout-generator/`)
- **Primary intent:** Transactional / Commercial — lifters wanting a structured hypertrophy or strength program built for their days and equipment.
- **Primary keyword:** PT-BR: `gerador de treino de musculação` (secondary: `montar treino de musculação`, `app para montar ficha de treino`, `treino hipertrofia personalizado`) | EN: `workout program generator` (secondary: `hypertrophy workout planner`, `free strength program builder`).
- **Recommended `<title>`:**
  - **PT-BR (58 chars):** `Gerador de Treino de Musculação Grátis e Editável | Taurifer`
  - **EN (57 chars):** `Free Strength & Hypertrophy Program Generator | Taurifer`
- **Recommended `<meta description>`:**
  - **PT-BR (155 chars):** `Monte uma ficha de musculação de 2 a 6 dias por semana para hipertrofia ou força, adaptada aos seus equipamentos. Editável, grátis, offline e sem criar conta.`
  - **EN (152 chars):** `Build an editable 2-to-6-day hypertrophy or strength program tailored to your schedule and gym equipment. Starts free in your browser with no sign-up.`
- **Recommended `<h1>`:**
  - **PT-BR:** `Gerador de treino de musculação para hipertrofia e força`
  - **EN:** `Build a structured strength or hypertrophy program`
- **Heading structure:** `<h1>` → `<h2>` Como o Taurifer monta seu treino (objetivo, 2–6 dias, equipamentos, prioridades) → `<h2>` Uma proposta editável, não uma camisa de força → `<h2>` Exemplos de divisões geradas (Full Body, Upper/Lower, PPL, Treino em Casa) → `<h2>` Da ficha montada à progressão de carga na academia → `<h2>` Perguntas frequentes (incluindo escopo informativo / CREF).
- **Primary CTA:** `Montar meu treino agora` (deep-links directly into Taurifer onboarding generator).
- **Internal links:** `/progressao-de-carga/`, `/metodologia/`, `/programas/`, `/privacidade/`.

#### 3. Progressive Overload Tracker (`https://taurifer.com/progressao-de-carga/` & `/en/progressive-overload/`)
- **Primary intent:** Commercial — intermediate lifters searching for a smarter gym logbook that calculates next-session targets.
- **Primary keyword:** PT-BR: `aplicativo de progressão de carga` (secondary: `controle de carga na musculação`, `diário de treino musculação`, `app para registrar treino`) | EN: `progressive overload tracker` (secondary: `RIR workout tracker`, `gym workout log`).
- **Recommended `<title>`:**
  - **PT-BR (57 chars):** `App de Progressão de Carga e Diário de Treino | Taurifer`
  - **EN (55 chars):** `Progressive Overload & RIR Workout Tracker | Taurifer`
- **Recommended `<meta description>`:**
  - **PT-BR (156 chars):** `Registre peso, repetições e repetições em reserva (RIR) em segundos. O Taurifer calcula sua próxima carga com o motivo explicado — grátis, offline e sem conta.`
  - **EN (156 chars):** `Log load, reps, and reps in reserve (RIR) in seconds. Taurifer computes your next target weight and reps with transparent reasoning — free and local-first.`
- **Recommended `<h1>`:**
  - **PT-BR:** `Progressão de carga calculada a partir do que você realmente levantou`
  - **EN:** `Progressive overload calculated from what you actually lifted`
- **Core content:** Plain-language breakdown of double progression + Capacity (`reps + RIR`), screenshot of *"Por que esse peso?"* (`#whySheet`), test-set calibration (with explicit barbell squat/bench/deadlift safety exclusion), weekly hard-set muscle volume audit, and CSV/JSON export.
- **Primary CTA:** `Acompanhar meu treino atual` / `Montar meu treino`.
- **Internal links:** `/metodologia/`, `/ferramentas/calculadora-rir-carga/`, `/comparativo/taurifer-vs-hevy/`, `/gerador-de-treino/`.

#### 4. Personal Trainers & Studio (`https://taurifer.com/personal/` & `/en/trainers/`)
- **Primary intent:** Commercial (B2B2C) — personal trainers looking for a simple, free way to author and deliver workout programs to clients.
- **Primary keyword:** PT-BR: `app para personal trainer grátis` (secondary: `aplicativo para enviar treino para aluno`, `montar ficha de treino para alunos`) | EN: `free app for personal trainers to send workouts` (secondary: `strength program sharing tool for coaches`).
- **Recommended `<title>`:**
  - **PT-BR (58 chars):** `Taurifer Studio — Envie Treinos para Alunos Sem Assinatura`
  - **EN (58 chars):** `Taurifer Studio — Send Client Programs by QR, No Account`
- **Recommended `<meta description>`:**
  - **PT-BR (155 chars):** `Monte programas de musculação, entregue por QR code ou link criptografado e revise as sessões enviadas pelo aluno. Tudo no seu dispositivo, sem conta nem mensalidade.`
  - **EN (152 chars):** `Author strength programs, hand them off by encrypted QR code or link, and review client-sent sessions locally in your browser. No account or SaaS fee.`
- **Recommended `<h1>`:**
  - **PT-BR:** `Entregue fichas de treino por QR code e revise o progresso dos alunos — sem mensalidade`
  - **EN:** `Deliver strength programs by QR code and review client sessions — with no subscription`
- **Core content:** Honest overview of the Trainer Loop (ADR 0026): local client list, editable templates, 7-day E2E encrypted relay handoff, client-initiated session updates, in-place program updates that preserve client history, explicit trade-offs (no cloud sync, manual backup export, no billing/CRM).
- **Primary CTA:** `Abrir o Taurifer Studio` → `https://studio.taurifer.com/` (note: wait to promote heavily until `relay.taurifer.com` creates are enabled for public trainers).
- **Internal links:** `/privacidade/`, `/metodologia/`, `/`.

#### 5. Methodology (`/metodologia/` & `/en/methodology/`) + Privacy (`/privacidade/` & `/en/privacy/`) + About (`/sobre/` & `/en/about/`)
- **Methodology `<title>` (PT-BR):** `Metodologia de Treino e Evidências Científicas | Taurifer` (57 chars) | **EN:** `Training Methodology & Evidence Base | Taurifer` (47 chars).
- **Privacy `<title>` (PT-BR):** `Privacidade e Arquitetura Local-First | Taurifer` (48 chars) | **EN:** `Privacy & Local-First Data Architecture | Taurifer` (50 chars).
- **About `<title>` (PT-BR):** `Sobre o Taurifer — Princípios, Criador e Contato` (48 chars) | **EN:** `About Taurifer — Principles, Creator & Contact` (46 chars).

---

## Step 5: Performance, Mobile, and Accessibility Audit

### Separate Evaluation: Public Acquisition Surface vs. Installed Application Experience

#### Field vs. Laboratory Measurements (`https://taurifer.com/`)

| Metric | Field Data (Cloudflare RUM 90d, Mobile, n=350) | Field Data (Cloudflare RUM 90d, Desktop, n=40) | Lab Data (Playwright Unthrottled, Mobile) | Lab Data (Playwright Slow-4G 1.6 Mbps / 150ms + 4× CPU) | Google "Good" Threshold |
| --- | --- | --- | --- | --- | --- |
| **TTFB** | `515 ms` (p75) | `254 ms` (p75) | `66 ms` | — | ≤ 800 ms |
| **FCP** | `1,579 ms` (p75) | `516 ms` (p75) | `364 ms` | `2,032 ms` | ≤ 1,800 ms |
| **LCP** | **`3,545 ms` (Needs Improvement)** | **`2,680 ms` (Needs Improvement)** | `448 ms` (mis-measured on hidden `H2.page-title` behind splash!) | `2,116 ms` (`H2#` behind splash); **real visual reveal (`bootReleasedMs`) = `16,211 ms`!** | ≤ 2,500 ms |
| **CLS** | `0.00` (Good) | `0.00` (Good) | `0.00` | `0.00` | ≤ 0.10 |
| **INP / TBT** | `104 ms` (Good) | **`608 ms` (Poor)** | — | **TBT = `4,402 ms` (Poor — 5 long tasks)** | INP ≤ 200 ms / TBT ≤ 200 ms |
| **Network Payload** | — | — | **59–62 requests, `1.98 MB` wire / `9.49 MB` decoded** | Same | < 500 KB landing budget |

### Verified Performance Findings (One Finding per Verified Opportunity)

1. **Blocking 3.78 MB Exercise Catalog Fetch on First-Run Boot ([app.js:27915](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/app.js#L27915)):**
   - `init()` awaits `loadExerciseCatalog()` (`./assets/exercise-catalog.json?v=067`, **409 KB** Brotli / **3.78 MB** decoded JSON) *before* rendering `#firstRun` and *before* calling `releaseBootSplash()`. Despite [exercise-catalog.js:1-3](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/exercise-catalog.js#L1-L3) documenting lazy on-demand loading, the landing page pays a 3.78 MB JSON download + parse tax for zero reason.
2. **Excessive Synchronous JavaScript Bundle on Landing Page ([index.html:1726-1778](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/index.html#L1726-L1778)):**
   - **46 unminified synchronous `<script>` tags** totaling **4.63 MB raw** (~1.21 MB gzip) load and parse before the landing page opens — led by `app.js` (1.94 MB), `i18n.js` (423 KB), `exercises.js` (371 KB), `program-editor.js` (230 KB), `durable-state.js` (172 KB), `workout-draft.js` (162 KB), `vendor/dnd-kit/dnd-kit.runtime.js` (107 KB), `program-entry.js` (105 KB), `motion-layer.js` (102 KB). None are needed to read a static landing page; this drives the **4,402 ms TBT** on mobile and **608 ms Desktop INP**.
3. **12-Second Boot-Stall Failure Tripped on Slow-4G Mobile ([index.html:108-114](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/index.html#L108-L114)):**
   - Because `#bootSplash` hides the entire viewport until all 46 scripts + 3.78 MB catalog finish, our Slow-4G + 4× CPU test took **16.2 seconds** to release `#bootSplash` — tripping `BOOT_STALL_MS = 12000` and flashing the *"Taurifer didn't start / Reload"* failure screen to first-time mobile visitors!
4. **Render-Blocking 843 KB Stylesheet ([index.html:36-37](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/index.html#L36-L37)):**
   - `styles.css?v=819` (**842.9 KB raw** / 167.6 KB wire) + `motion-polish.css?v=643` (16.3 KB) block first paint with CSS for the entire workout tracker, modals, charts, and editors when a landing visitor only needs ~15–20 KB of landing styles.
5. **Service Worker Atomic Precache Bloat & 38 Duplicate Fetches ([sw.js:2-44](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/sw.js#L2-L44)):**
   - Precaches **203 entries** totaling **17.74 MB raw (~6.58 MB wire)**, including **38 duplicate versioned+unversioned asset pairs** (wasting **5.11 MB raw / ~1.27 MB wire** on double-fetching `app.js`, `styles.css`, `i18n.js`, `exercises.js`, etc.) plus all 96 `.webp` exercise illustrations (2.93 MB).
6. **Suboptimal HTTP Caching & Missing Early Hints (`taurifer.com` live headers):**
   - Versioned scripts and styles (`?v=819`, `?v=829`) and unversioned fonts (`/fonts/plexsans.woff2`) return `max-age=14400, must-revalidate`. Longer immutable caching would require a URL whose version changes when the asset bytes change.
   - `/assets/exercise-catalog.json?v=067` returns `max-age=0, must-revalidate` (`cf-cache-status: DYNAMIC`) — uncached at Cloudflare's edge!
   - `/sw.js` returns `max-age=14400` instead of `max-age=0, must-revalidate` (delays update discovery).
   - Cloudflare `early_hints` is `off`.
7. **Font Loading ([styles.css:10-13](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/styles.css#L10-L13)):**
   - Good: Self-hosted IBM Plex `.woff2` (`fonts/plexsans.woff2` 45.7 KB + 3 mono weights, 140 KB total) with `font-display: swap`. Opportunity: add `<link rel="preload" as="font" type="font/woff2" href="fonts/plexsans.woff2" crossorigin>` on static landing pages so the hero H1 font starts downloading immediately with HTML.
8. **Compression:**
   - Verified **Brotli (`content-encoding: br`)** is active on Cloudflare for HTML, CSS, JS, and JSON. No issue here.
9. **`studio.taurifer.com` Poor CLS (`0.281`):**
   - [studio/index.html:17](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/studio/index.html#L17) renders an empty `<section id="studio" hidden>` and injects content after 26 synchronous scripts (`916 KB` wire / `5.85 MB` decoded), producing a `0.281` layout shift.

### Mobile, Accessibility & PWA UX Assessment
- **Android Chrome & iOS Safari:** Viewport meta ([index.html:6](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/index.html#L6)) preserves pinch-zoom (good for WCAG 2.2 AA and ADR 0018). iOS startup splash images are thoroughly defined ([index.html:19-35](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/index.html#L19-L35)). However, **first-time cold load friction on Android Chrome (4G)** is severe due to the 1.98 MB / 16.2 s boot stall.
- **Touch targets:** Verified via Playwright on `#firstRun` (390×844 viewport): **all 19 interactive, non-inert controls** meet ≥44×44 px (`0` violations).
- **Accessibility & semantic HTML:** Strong WCAG 2.2 AA contrast discipline ([PRODUCT.md:287](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/PRODUCT.md#L287)), reduced-motion centralization (`motion-layer.js`), and accessible `<details>/<summary>` FAQs — **but** undermined on the landing page by wrapping the entire public page in `role="dialog" aria-modal="true"` ([index.html:709](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/index.html#L709)), exposing 6 `<h1>` tags in one document, leaving `alt=""` on the informative paste-review screenshot ([index.html:866](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/index.html#L866)), and leaving real-device VoiceOver/TalkBack verification open ([docs/backlog.md:8](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/docs/backlog.md#L8)).
- **PWA Installation Friction:** Good iOS Safari step-by-step instructions in FAQ #2 and one-hour encrypted install transfer (ADR 0013). Decoupling lightweight static acquisition pages from the heavy PWA shell keeps offline functionality and local storage 100% intact while making first visit instant.

---

## Step 6: Structured Data

### Eligibility & Policy Distinction
- **Valid Schema.org ≠ Google Rich Result eligibility:**
  - `WebApplication` / `SoftwareApplication`: Eligible for Google's Software App rich result (note: star rating requires real, verified `aggregateRating` — **do NOT fabricate ratings or review counts**; still valid and valuable with `name`, `operatingSystem`, `applicationCategory`, `offers` at `0` for the free core).
  - `BreadcrumbList`: Eligible for Google Breadcrumb rich results on subpages.
  - `Organization` & `WebSite`: Support Google Knowledge Graph / site name / brand entity disambiguation and AI search entity linking.
  - `Article` / `TechArticle` (for `/metodologia/`): Supports publisher/author/dateModified signals.
  - **`FAQPage`: DO NOT rely on it for Google Rich Results.** Per Google Search Central's August 2023–present policy, FAQ rich results are restricted to well-known authoritative government and health sites; adding `FAQPage` will not produce SERP accordions for Taurifer (though visible `<details>/<summary>` Q&A copy remains very helpful for users and AI extraction).
  - `ProfilePage` / `VideoObject`: Not applicable today (no public user profiles or hosted product videos exist yet).

### Ready-to-Implement JSON-LD (100% Verified Facts — Zero Fabricated Ratings, Prices, or Claims)

#### 1. PT-BR Homepage (`https://taurifer.com/`) — `Organization` + `WebSite` + `WebApplication`

```html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "https://taurifer.com/#organization",
      "name": "Taurifer",
      "url": "https://taurifer.com/",
      "logo": {
        "@type": "ImageObject",
        "url": "https://taurifer.com/icons/icon-512.png",
        "width": 512,
        "height": 512
      },
      "email": "mailto:pchagas96@gmail.com",
      "contactPoint": {
        "@type": "ContactPoint",
        "contactType": "customer support",
        "email": "pchagas96@gmail.com",
        "availableLanguage": ["Portuguese", "English"]
      },
      "sameAs": [
        "https://github.com/pedrochagasmaster/repforge"
      ]
    },
    {
      "@type": "WebSite",
      "@id": "https://taurifer.com/#website",
      "url": "https://taurifer.com/",
      "name": "Taurifer",
      "inLanguage": ["pt-BR", "en"],
      "publisher": {
        "@id": "https://taurifer.com/#organization"
      }
    },
    {
      "@type": "WebApplication",
      "@id": "https://taurifer.com/#app",
      "name": "Taurifer",
      "url": "https://taurifer.com/",
      "applicationCategory": "HealthApplication",
      "applicationSubCategory": "Strength Training & Progressive Overload Tracker",
      "operatingSystem": "Web, Android, iOS",
      "browserRequirements": "Requires JavaScript. Works offline after first load as a Progressive Web App.",
      "inLanguage": ["pt-BR", "en"],
      "isAccessibleForFree": true,
      "description": "Aplicativo web local-first de musculação para montar programas de treino, registrar séries, cargas e repetições em reserva (RIR) e calcular a progressão de carga sem criar conta.",
      "featureList": [
        "Gerador de programas de musculação editáveis (2 a 6 dias por semana)",
        "Registro rápido de carga, repetições e repetições em reserva (RIR)",
        "Recomendações determinísticas de progressão de carga com explicação",
        "Cronômetro de descanso integrado e auditoria de volume semanal por músculo",
        "Funciona offline sem conta, com exportação em JSON, CSV e texto"
      ],
      "offers": {
        "@type": "Offer",
        "price": "0",
        "priceCurrency": "BRL",
        "availability": "https://schema.org/InStock",
        "description": "Gratuito para montar programas, registrar treinos e acompanhar a progressão de carga."
      },
      "publisher": {
        "@id": "https://taurifer.com/#organization"
      }
    }
  ]
}
</script>
```

*(Note: Add the founder's personal site `https://pedroandrietta.com` and official Instagram/X profiles to `sameAs` once confirmed by the owner. On `/en/`, mirror the `WebApplication` node with `"inLanguage": "en"`, English `description`/`featureList`, and `"priceCurrency": "USD"`.)*

#### 2. Subpages (e.g., `https://taurifer.com/gerador-de-treino/`) — `BreadcrumbList`

```html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  "itemListElement": [
    {
      "@type": "ListItem",
      "position": 1,
      "name": "Taurifer",
      "item": "https://taurifer.com/"
    },
    {
      "@type": "ListItem",
      "position": 2,
      "name": "Gerador de Treino",
      "item": "https://taurifer.com/gerador-de-treino/"
    }
  ]
}
</script>
```

#### 3. Methodology Page (`https://taurifer.com/metodologia/`) — `TechArticle`

```html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "TechArticle",
  "headline": "Como o Taurifer calcula a progressão de carga e monta programas de musculação",
  "inLanguage": "pt-BR",
  "url": "https://taurifer.com/metodologia/",
  "datePublished": "2026-12-01",
  "dateModified": "2026-12-01",
  "publisher": {
    "@id": "https://taurifer.com/#organization"
  },
  "mainEntityOfPage": "https://taurifer.com/metodologia/"
}
</script>
```

*(Add `"author": {"@type": "Person", "name": "...", "url": "..."}` once the owner confirms public author attribution, and `"reviewedBy"` only after a real CREF-registered Physical Education professional reviews the content.)*

---

## Step 7: E-E-A-T and Trustworthiness

### Current Trust & E-E-A-T Assessment

| E-E-A-T Dimension | Status Today | Verified Evidence |
| --- | --- | --- |
| **Identifiable creator / organization** | **Missing on `taurifer.com`** | Zero name, bio, legal entity, or link to creator on `taurifer.com` — even though `pedroandrietta.com` already publicly indexes Taurifer as Pedro Andrietta's project. |
| **Product purpose & development philosophy** | **Strong inside repo; mostly hidden online** | `PRODUCT.md` and `docs/brand-guide.md` articulate a deeply coherent *"quiet training partner / analytical independence / measure, don't motivate"* philosophy that is barely explained publicly. |
| **Accessible contact & privacy documentation** | **Incomplete** | No contact email or support link anywhere on `taurifer.com`. Privacy is trapped in an in-app sheet (`#privacySheet`) with no indexable `/privacidade/` URL. |
| **Accuracy of local-first privacy description** | **Very good, 1 minor drift** | Accurately discloses local storage, `#setup=` unencrypted bearer link, iOS `repforge_setup_v1` cookie, 7-day EU encrypted relay, and 1-hour install transfer. **Drift to fix:** `landing.faq.data.a1` explicitly discloses masked screen recordings, whereas `privacy.telemetry.body` does not mention recordings (only "coarse product funnels"). |
| **Transparent reasoning for training recommendations** | **Strong in-app; invisible pre-signup** | In-app `#whySheet` explains target math clearly, and `docs/plan-047-science-source-ledger.md` cites 14+ peer-reviewed PubMed meta-analyses (2026 ACSM Position Stand PMID 41843416, Pelland et al. PMID 41343037, etc.) — but **none** of this is published publicly. |
| **Exercise biomechanical accuracy & provenance** | **Strong schema; legal & PT-BR gates open** | `assets/exercise-catalog.json` has rich biomechanical fields, but [scripts/build-pages-dist.mjs:13-14](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/scripts/build-pages-dist.mjs#L13-L14) notes legal provenance review is still pending and [docs/backlog.md:16](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/docs/backlog.md#L16) shows ~1,217/1,345 PT-BR names awaiting review. |
| **Brazil YMYL & CREF Regulatory Posture** | **Critical requirement ([PRODUCT.md:92-95](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/PRODUCT.md#L92-L95))** | Prescribing physical exercise is regulated in Brazil by CONFEF/CREF. Public pages must never claim Taurifer acts as a personal trainer/coach, must include a plain-language disclaimer (*ferramenta de organização e cálculo de treino, não substitui orientação de profissional de Educação Física com CREF*), and should bring a CREF-registered reviewer on board before commercialization or broad educational publishing. |
| **Screenshots, testimonials & reviews** | **Truthful (zero fake claims)** | Paste-review screenshot and live interactive demo reflect real app UI; zero fake testimonials or ratings (must stay strictly truthful!). |

### Owner Decisions Recorded (2026-11-30) & Remaining Inputs
Confirmed by the founder on 2026-11-30:
- **Public contact & support email (Confirmed):** `pchagas96@gmail.com` (for `/sobre/`, `/privacidade/`, footer, and JSON-LD `Organization`).
- **AI crawler `robots.txt` policy (Confirmed):** Allow search/retrieval crawlers (`Googlebot`, `Bingbot`, `OAI-SearchBot`, `ChatGPT-User`, `Claude-SearchBot`, `Claude-User`, `PerplexityBot`, `Applebot`) and disallow AI model-training crawlers (`GPTBot`, `ClaudeBot`, `Google-Extended`, `Applebot-Extended`, `CCBot`).
- **Legacy GitHub Pages (`https://pedrochagasmaster.github.io/repforge/`) (Confirmed retired):** No active installs rely on it; safe to disable GitHub Pages directly to eliminate the duplicate host.
- **Proposed PT-BR/EN `<title>`, `<meta description>`, category kicker, and closed-enum telemetry properties (`entry_surface`, `referrer_class`) (Approved):** Cleared for implementation.

Still optional/open before publishing `/sobre/` and `/metodologia/`:
1. **Public founder / entity naming & links:** Confirm whether `/sobre/` and JSON-LD should also name Pedro Andrietta and link `https://pedroandrietta.com` (and any social handles), or keep contact at `pchagas96@gmail.com` only.
2. **CREF professional review timeline:** Confirm whether `/metodologia/` should initially state software-engineering authorship + educational/tool scope (non-prescription disclaimer) until a CREF-registered physical education professional reviews it before commercialization.

---

## Step 8: Keyword Research and Search Intent

> **Data Honesty Notice:** Exact monthly search volumes and keyword difficulty (KD) scores require Google Ads Keyword Planner / GSC / Ahrefs (unavailable in this environment — see **Step 14**). The matrix below classifies **verified live SERP composition, observed competitors, search intent, product fit, and expected activation probability**, with relative demand/difficulty clearly labeled as **hypotheses pending Keyword Planner validation**.

### Primary Market: Brazilian Portuguese (`pt-BR`)

| Keyword Cluster (PT-BR) | Search Intent | Verified Live SERP Composition | Observed Competitors | Est. Difficulty (Hypothesis) | Target Page Type | Fit to Shipped Taurifer | Activation & Retention Potential | Effort | Priority |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `alternativas ao Hevy` / `alternativas ao Strong` / `app de treino sem limite de fichas` | Commercial Investigation | Reddit threads, translated EN blogs (`ellim.app`, `arrowfitnessapp.com`, `gymnoteplus.com`), thin listicles | Hevy, Strong, Caliber, FitNotes, Boostcamp | **Low–Medium** (huge PT-BR gap!) | Comparison pages (`/comparativo/taurifer-vs-hevy/`, `vs-strong/`) | **Exact** (free unlimited core, progression targets, no account) | **Very High** (active loggers hitting paywalls) | Low | **P1** |
| `app de progressão de carga` / `controle de carga na musculação` / `app que calcula carga de treino` | Commercial | Mix of blog posts (`exame.com`, `griptapp.com`), Google Play listings (`Gym WP`, `Hevy`, `Alpha Progression`) | Hevy, Gym WP, Alpha Progression, Gript | **Medium** (web SERPs are mostly Play Store & generic articles) | Dedicated feature page (`/progressao-de-carga/`) | **Exact** (Taurifer's #1 differentiator!) | **Very High** (core ICP: structured progression lifters) | Low–Med | **P1** |
| `app para personal trainer grátis` / `enviar treino para aluno` / `montar ficha de treino para alunos` | Commercial (B2B2C) | Paid Brazilian SaaS sites (`mfitpersonal.com.br`, `tecnofit`, `nexur`, `welltrainer.com.br`, `personalgo.com.br`) | MFIT Personal, Tecnofit, Nexur, WellTrainer | **Medium** (strong paid SaaS incumbents, zero free local-first QR option!) | Trainer landing page (`/personal/`) → `studio.taurifer.com` | **Exact** (ADR 0026 Trainer Loop + Studio) | **Very High** (1 trainer = 10–40 lifters) | Low | **P1** |
| `gerador de treino de musculação` / `app para montar treino` / `montar ficha de treino grátis` | Transactional / Commercial | Play Store apps (`Gym WP`, `Gym Day`, `Hevy`), generic listicles (`pozze.com.br`, `smartfit.com.br`) | Gym WP, Fitbod, Hevy, Smart Fit | **Medium–High** | Dedicated generator page (`/gerador-de-treino/`) | **Exact** (baseline generator ships today) | **High** (matches generator-first onboarding) | Low–Med | **P1** |
| `app de treino` / `aplicativo de musculação` / `aplicativo de treino gratuito` / `diário de treino` | Broad Commercial | Dominated by Google Play / App Store listings, Hevy, Gym WP, Smart Fit, Exame/TechTudo listicles | Hevy, Gym WP, Smart Fit, Strong, Fitbod | **High** | Homepage (`/`) | **Strong** | **Medium–High** (broader mix of casual + serious) | Medium | **P1** (via Home) |
| `calculadora de volume de treino` / `calculadora RIR` / `calculadora 1RM` | Informational / Tool | Brazilian fitness sites (`welltrainer.com.br`, `trainerconnect.com.br`, `arvo.guru`, `hipertrofia.org`), mostly basic forms | Hipertrofia.org, WellTrainer, Arvo | **Low–Medium** (especially RIR & volume!) | Interactive static tools (`/ferramentas/...`) | **Strong** (uses Taurifer's real engine math & volume rules) | **Medium–High** (evidence-based hypertrophy crowd) | Medium | **P2** |
| `divisão de treino` / `treino upper lower 4 dias` / `treino PPL` / `treino full body 3x` / `treino em casa halteres` | Informational / Transactional | `hipertrofia.org`, YouTube, generic fitness portals (static PDFs/tables, zero interactive launch) | Hipertrofia.org, Growth blog, YouTube | **Medium–High** (long-tail splits = Medium) | Curated template hub (`/programas/...`) | **Exact** (shipped Growth/Balanced/Strength/Home families) | **High** (1-tap launch into executable program) | Medium | **P2** |
| `progressão de carga` (head informational) / `treino para hipertrofia` | Broad Informational | Heavy media portals, `hipertrofia.org`, YouTube | Hipertrofia.org, Tua Saúde, GE | **Very High** | `/metodologia/` + future pillar guide | **Medium** | **Low–Medium** (early funnel) | High | **P3** |

### Secondary Market: English (`en`)

| Keyword Cluster (EN) | Search Intent | Verified Live SERP Composition | Observed Competitors | Est. Difficulty (Hypothesis) | Target Page Type | Fit & Opportunity vs. BR | Priority |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `workout tracker without account` / `local-first workout tracker` / `privacy workout tracker` / `offline workout tracker PWA` | Commercial (Niche) | Indie apps (`ironsideapp.com`, `liftlog.online`, `fitnotes`, GitHub PWAs like `Ballast`), Reddit (`r/fitness`, `r/privacy`) | FitNotes, LiftLog, Ironside, Ballast | **Low** (very winnable niche!) | `/en/` + `/en/privacy/` | **Exact** — immediate EN wedge where big SaaS apps require accounts | **P1 (EN wedge)** |
| `Hevy alternative` / `Strong alternative` / `Fitbod alternative` | Commercial Investigation | Reddit, indie comparison blogs, Boostcamp, Liftosaur, Caliber | Boostcamp, Liftosaur, Caliber, FitNotes | **Medium–High** | `/en/compare/taurifer-vs-hevy/`, `vs-strong/` | **Strong** — high intent, far cheaper to maintain once PT-BR pages exist | **P2** |
| `progressive overload tracker` / `RIR workout tracker` / `hypertrophy workout planner` | Commercial | Boostcamp, Alpha Progression, RP Hypertrophy, Liftosaur, MacroFactor Workouts, StrengthLog | Alpha Progression, RP, Boostcamp, Liftosaur | **High** | `/en/progressive-overload/`, `/en/workout-generator/` | **Strong** product fit, tougher SERP than PT-BR | **P2** |
| `training volume calculator` / `RIR calculator` | Tool | StrengthLog, RP, MuscleWiki, calculator sites | StrengthLog, MuscleWiki | **Medium–High** | `/en/tools/...` | Moderate — build only as low-cost EN mirrors of PT-BR tools | **P3** |
| `workout tracker` / `free workout tracker` / `strength training app` | Broad Commercial | App Store / Play Store, Garage Gym Reviews, Hevy, Strong, Boostcamp, JEFIT | Hevy, Strong, Boostcamp, JEFIT, Fitbod | **Extreme** | `/en/` | Do **not** chase head EN terms directly; build authority through niche wedges first | **P4 (Long-term)** |

**Strategic Market Verdict:** **Brazil (`pt-BR`) is overwhelmingly the highest-ROI organic market** — verified by first-hand probes showing that almost every global strength-progression competitor (`Hevy`, `StrengthLog`, `Liftosaur`, `Alpha Progression`, `Boostcamp`) has **zero** Brazilian Portuguese web SEO footprint, and `Gravl` uses European Portuguese (*"ginásio"*). In English, focus exclusively on low-competition high-fit wedges (*local-first / no-account / offline PWA workout tracker* and *Hevy/Strong alternatives*) as lightweight mirrors of the PT-BR pages.

---

## Step 9: Competitive SEO Analysis (First-Hand Verified)

| Competitor | Highest-Value Organic Assets | Exercise / Program Libraries | Calculators / Tools | Comparison Pages | Verified PT-BR Web Coverage | Key Gap Taurifer Can Exploit |
| --- | --- | --- | --- | --- | --- | --- |
| **Hevy** (`hevyapp.com`) | `/exercises/` (400+ GIFs), `/blog/` (splits, guides, PT blog), strength standards | Strong EN exercise library; app has community routines | 1RM & Strength Level calculators (EN) | Yes (vs. Strong, JEFIT) | **NONE** (`/pt/` & `/pt-br/` return **404**; only app & help center localized) | No Brazilian Portuguese web SEO; passive logger (doesn't compute RIR-calibrated next-set targets); caps free routines at 4; requires cloud account. |
| **Strong** (`strong.app`) | Minimal marketing site, brand searches, App Store dominance | Minimal web library | None prominent on web | No | **Weak/None** (`/pt/` redirects to `/pt`) | Restrictive 3-routine free tier; no program generator; no progression engine; minimal SEO investment. |
| **Gravl** (`gravl.ai`) | Localized landing pages, AI workout planner positioning, sitemap | App-centric | Minimal web tools | Some | **Exists (`/pt` = 200), BUT European Portuguese** (*"ginásio"*, *"o seu plano"*)! | Awkward PT-PT copy for Brazilian lifters; paywalled adaptive features; opaque "AI" vs. Taurifer's transparent deterministic rules. |
| **Alpha Progression** (`alphaprogression.com`) | Progression-first positioning, app store ASO | App-centric | Minimal web tools | Limited | **NONE** (`/pt` 302 → `/en/pt`) | Priced at international premium; zero PT-BR web SEO; cloud account required. |
| **Boostcamp** (`boostcamp.app`) | Massive program hub (`coaches-program-sitemap.xml`, `users-program-sitemap.xml`, 14,000+ programs), coach pages | Massive EN program directory (GZCLP, nSuns, PPL, Helms) | Plate & 1RM tools (app/web) | Yes | **NONE** (`/pt` serves `<html lang="en">` canonicalized to `/`) | English-only web footprint; auto-progression locked behind Pro ($59.99/yr); requires account. |
| **Liftosaur** (`liftosaur.com`) | Technical docs, Liftoscript progression guides, Reddit community backlinks | Built-in template docs (EN) | Scripting/progression | Reddit-driven | **NONE** (`/pt/` returns **404**) | Steep scripting learning curve; English-only; programmer-oriented UI vs. Taurifer's calm mobile floor UX. |
| **StrengthLog** (`strengthlog.com`) | Deep science-backed blog + exercise directory + calculators (Yoast sitemap index) | Extensive EN + Swedish library | 1RM, strength standards, volume tools | Yes | **NONE** (`/pt/` returns **404**) | Zero PT-BR presence; proves how powerful science-backed calculators + transparent methodology are for organic trust. |
| **MuscleWiki** (`musclewiki.com`) | Interactive SVG body-map directory (`/exercises/[muscle]/[equipment]`), video loops | Industry benchmark visual directory | Macro, 1RM, calorie tools | No | Bot-protected (`403` to non-browser) | Encyclopedia-first, not a progression-first tracker; hard to beat on generic anatomy queries, easy to beat on executable progression workflows. |
| **Fitbod / JEFIT / MacroFactor Workouts** | Fitbod: AI blog + exercise guides; JEFIT: legacy exercise DB; MacroFactor: deep science content (USD-priced, EN-first) | Large EN libraries | Fitbod/JEFIT basic tools | Fitbod comparison pages | Minimal/EN-first on web | High USD pricing or ad-heavy free tiers (JEFIT); none serve Brazilian Portuguese local-first web search well. |
| **Brazilian Incumbents** (`Hipertrofia.org`, `Gym WP`, `MFIT Personal`, `Tecnofit`, `Nexur`) | **Hipertrofia.org:** dominates PT-BR informational SEO (splits, articles, macros). **Gym WP:** Play Store ASO leader. **MFIT/Tecnofit/Nexur:** B2B SaaS blogs & landing pages for personal trainers. | Hipertrofia.org: static articles; MFIT: 1,800+ videos behind paywall | Hipertrofia.org: TDEE/IMC/macros (weak on RIR/volume!) | MFIT/WellTrainer review posts | **100% PT-BR** | **Hipertrofia.org has no interactive workout app** (dead-end reading!); **Gym WP** has weak web SEO and no deterministic RIR progression engine; **MFIT/Tecnofit/Nexur** charge monthly SaaS fees to trainers (no free local-first QR handoff). |

**The Asymmetric PT-BR Wedge:** Global progression apps ignore Brazilian web SEO; Brazilian web publishers (`hipertrofia.org`) have no executable workout app; Brazilian trainer platforms (`MFIT`/`Tecnofit`) monetize via paid SaaS subscriptions. Taurifer sits directly in the uncontested intersection: **native Brazilian Portuguese, deterministic science-backed progression, instant browser-runnable programs, and free account-free trainer handoff.**

---

## Step 10: Programmatic SEO and Product-Led Acquisition Assessment

| Opportunity | Actual Search Demand | Existing Product Data Ready? | Unique User Value & Differentiation | Scientific Accuracy | Risk of Thin / Spam Content | Effort & Maintenance | Conversion Potential | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **1. RIR & Working-Load / Progression Calculator** | Medium–High (PT-BR underserved!) | **Yes** (`progression-engine.js`, `effort-calibration.js`) | High — shows real next-set target logic & RIR guidance instead of a dumb Epley box | High (cite PMID 34542869, 37967832) | Very Low (1–2 rich utility pages) | Low–Medium | **High** | **GO (Next 60–90 days)** |
| **2. Weekly Training Volume Calculator (Hypertrophy)** | Medium–High (PT-BR underserved) | **Yes** (fractional muscle-attribution rules, ADR 0015) | High — separates direct vs. indirect sets per Pelland et al. (PMID 41343037), no magic quota | Very High | Very Low (1 rich tool page) | Low–Medium | **High** | **GO (Next 60–90 days)** |
| **3. Curated Workout Split & Program Template Pages (6–8 pages)** | High (*treino upper lower*, *PPL*, *full body*, *treino em casa*) | **Yes** (shipped Growth, Balanced, Strength, Home families + `#setup=v4` links) | Very High — 1-tap **"Abrir no Taurifer"** turns a static split article into an active, progressing program | High (`plan-047-science-source-ledger.md`) | Low (if strictly capped at 6–8 deep, distinct pages) | Medium | **Very High** | **GO (Next 60–90 days)** |
| **4. Training Frequency & Equipment-Specific Programs** | Medium (*treino 3x por semana*, *treino com halteres em casa*) | **Yes** (2–6 day siblings + Home family) | High if merged into the 6–8 curated template pages above; **thin** if spun into 50 combinations | High | **High** if multiplied combinatorially (goal × days × equipment) | Medium | Medium–High | **MERGE into #3 (max 6–8 pages; NO combinatorial matrix)** |
| **5. Individual Exercise Pages (1,345 catalog movements)** | High (EN & PT-BR) | **NO — BLOCKED** (~1,217/1,345 missing PT-BR names; legal provenance review open in `build-pages-dist.mjs:13-14`; 644 have no media; Gym visual 180×180 license terms) | Medium–High *only* if paired with Taurifer's joint-action/stability/progression-role data | High schema, incomplete PT copy | **VERY HIGH today** (scaled thin/mixed-language pages violate Google Spam Policies!) | High | Low–Medium per visit | **DEFER / GATE** — pilot max **128 generator movements** ONLY after legal + `#315` PT + media clearance |
| **6. Muscle-Group-Specific Program Pages** | Medium | Partially (priority slots exist in generator) | Low–Medium at alpha stage | Medium | Medium–High (overlaps with split pages) | Medium | Medium | **DEFER (Post-Alpha)** |
| **7. Estimated 1RM Calculator (Standalone)** | High | Partial (`CONTEXT.md` forbids calling estimates "true max" / "e1RM" in domain copy) | Low differentiation alone — combine into the RIR & Load Estimator (#1) with honest accuracy bounds | High if framed honestly | Low | Low | Medium | **FOLD into #1** (honest Capacity/RIR framing) |
| **8. Publicly Shareable User Training Programs** | Low (unpredictable) | Exists in `#setup=` fragments | Privacy risk + UGC spam/duplicate content risk | Unverified (user-authored) | **Extreme** (doorway/spam/privacy violation) | High moderation | Low | **DO NOT INDEX (EVER)** |

---

## Step 11: AI Search Discoverability

### Current Visibility Across AI Answer Engines
- **Observed today:** In live search-grounded synthesis (`search_web` queries for *"best free workout tracker"*, *"workout tracker without account"*, *"alternativas ao Hevy"*, *"app de treino musculação Brasil"*), **Taurifer has 0% visibility**. Even on the exact niche query *"workout tracker without account privacy local-first strength training app"*, AI engines surface `LiftLog`, `Ballast`, `Ironside`, `FitNotes`, and `Offline Workout Tracker` — citing their clean static HTML websites, GitHub repos, and Reddit threads.
- **Why Taurifer is invisible to AI search right now (verified causes):**
  1. **JS-hidden content:** Live retrieval bots (`OAI-SearchBot`, `ChatGPT-User`, `PerplexityBot`, `Claude-SearchBot`, `Claude-User`) typically fetch raw HTML without running 46 JS files — seeing only 95 characters of `"Today TODAY'S SESSION Start workout..."`.
  2. **Zero PT-BR HTML:** Eliminates Taurifer from Portuguese-language prompts in ChatGPT, Gemini, Perplexity, and Google AI Overviews in Brazil.
  3. **Zero structured product/methodology documentation:** AI engines need concise, factual, self-contained prose answering *"What does Taurifer do? Is it free? Does it require an account? How does it calculate progressive overload? Who is it for?"* directly in raw HTML.
  4. **Zero corroborating third-party mentions:** No Reddit discussions, no indie directories, empty GitHub repo description/homepage, only 1 external mention (`pedroandrietta.com`).

### Established Discoverability Practices vs. Speculative Tactics
- **Established, evidence-backed practices (DO these):**
  - Serve complete, factual, plain-language PT-BR and EN static HTML with clear headings, concise comparison tables, explicit pricing/free-tier scope, and transparent methodology (`plan-047-science-source-ledger.md`).
  - Explicitly allow `Googlebot`, `Bingbot`, `OAI-SearchBot`, `ChatGPT-User`, `Claude-SearchBot`, `Claude-User`, and `PerplexityBot` in `robots.txt` (and verify Cloudflare Bot settings don't block them).
  - Submit sitemaps to **Google Search Console** (feeds Google Search, AI Overviews, AI Mode, and Gemini) and **Bing Webmaster Tools** (feeds Bing, Microsoft Copilot, and historically parts of ChatGPT/Search retrieval).
  - Build real third-party corroboration: GitHub repo metadata + README, `pedroandrietta.com` link, authentic community launches (r/Maromba, TabNews, Hacker News / Show HN for local-first PWA engineering, creator field-test writeups).
- **Speculative / waste-of-time tactics (DO NOT do):**
  - Do **not** create `llms.txt` (no major AI search engine documents reliance on it for ranking or citations).
  - Do **not** stuff hidden "AI prompts", fake review schema, or synthetic Q&A spam.

---

## Step 12: Conversion and Organic Acquisition Measurement Audit

### 10-Stage Organic Acquisition Funnel: Current Measurability

| Stage | Funnel Step | Measurable Today? | Current System & Verified Source | Exact Gap |
| --- | --- | --- | --- | --- |
| 1 | **Search impression** | **No** | GSC / Bing WMT not connected | Must verify `taurifer.com` in GSC & Bing Webmaster Tools. |
| 2 | **Search result click** | **No** | GSC / Bing WMT not connected | Same as above. |
| 3 | **Public landing page visit** | **Partially** | Cloudflare Web Analytics RUM (`siteTag` active, 10% adaptive sampling, shows `requestPath`, `refererHost`, `countryName`, `deviceType`) | Sampled (noisy at low alpha traffic); cannot join to in-app product funnel; `studio.taurifer.com` zone auto-tag logged 0 events. |
| 4 | **Application entry** | **Partially** | PostHog `app_boot` + `landing_viewed` + `landing_action` ([telemetry.js:158-160](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/telemetry.js#L158-L160)) | Drops referrer/search source ([posthog-init.js:68](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/posthog-init.js#L68)) and has no `entry_surface` slug, so organic visits are pooled with direct/founder traffic! |
| 5 | **Program creation / selection** | **Yes** | PostHog `onboarding_started` → `program_path_selected` → `generator_completed`/`template_selected`/`program_import_*` → `program_activated` ([telemetry.js:163-185](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/telemetry.js#L163-L185)) | Well-instrumented; needs entry-source attribution from Stage 4. |
| 6 | **First completed workout** | **Yes** | PostHog `first_set_logged` → `session_completed` (`telemetry.js:186, 192`) | Well-instrumented (`alpha-scorecard.md:44`). |
| 7 | **Subsequent workouts (W1 / W4)** | **Yes** | PostHog repeat `session_completed` with `days_since_last` ([telemetry.js:192](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/telemetry.js#L192), `alpha-scorecard.md:48-49`) | Requires witnessed `first_run=true` boot + mature 7d/28d window. |
| 8 | **Training block completion** | **Yes** | PostHog `block_review_viewed{completion}` + `block_transition_chosen` ([telemetry.js:197-198](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/telemetry.js#L197-L198)) | Well-instrumented. |
| 9 | **Continued usage** | **Yes** | PostHog `session_completed` + `active_program_edited` + `block_transition_chosen` | Well-instrumented. |
| 10 | **Potential paid conversion** | **Not yet applicable** | Pro tier gated post-alpha ([docs/backlog.md:50-60](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/docs/backlog.md#L50-L60); fake doors prohibited) | Add closed commerce events only after Pro entitlement ADR ships. |

### Minimal, Privacy-Respecting Measurement Additions (Preserves Local-First & Closed Schema)
Without enabling PostHog `person_profiles`, cookies, IP retention, or raw URL capture:
1. **Verify `taurifer.com` in Google Search Console & Bing Webmaster Tools** (Domain property on `taurifer.com` via Cloudflare DNS TXT record) — solves Stages 1–2 with zero client JS.
2. **Keep Cloudflare Web Analytics** for coarse, cookieless pageviews and **real-user Core Web Vitals (LCP/INP/CLS)** by device and country — fixes Stage 3 + CWV monitoring.
3. **Add 2 closed-enum properties to `telemetry.js` (`app_boot` / `landing_viewed`, owner approval required per hard rule 7):**
   - `entry_surface`: closed enum of allowlisted public static pages (`home_pt`, `home_en`, `generator`, `overload`, `trainers`, `methodology`, `calc_rir`, `calc_volume`, `compare_hevy`, `compare_strong`, `template`, `other`). Passed via `sessionStorage` when a user clicks a CTA from a static page into the PWA — **no query-string PII, no cookies**.
   - `referrer_class`: closed enum computed client-side from `document.referrer` hostname only (`search_google`, `search_bing`, `search_other`, `ai_search`, `social`, `github`, `direct`, `other`) — never sends the raw referrer URL or query string!
4. **Maintain strict 3-cohort separation** ([docs/measurement/posthog-measurement-setup.md:28-32](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/docs/measurement/posthog-measurement-setup.md#L28-L32)):
   - **Confirmed internal/founder** (`internalInstallationIds` private roster) — always excluded from organic KPIs.
   - **Confirmed independent testers/pilots** (`pilotInstallationIds` private roster).
   - **Unclassified organic installations** — reported separately and never silently merged with founder traffic; watch `docs/measurement/live-privacy-findings-2026-10-29.md` §1 (`$process_person_profile: false` fix + PostHog `anonymize_ips: true`) so privacy compliance stays airtight.

---

## Step 14: What Cannot Be Verified (Explicit Gaps & Obtaining Plan)

| Unavailable Data Source | Why It Matters | How to Obtain It | Proportionate Tooling | Recommendations Remaining Provisional Until Verified |
| --- | --- | --- | --- | --- |
| **1. Google Search Console performance & index coverage** | Confirms exact indexed URLs, crawl errors, soft-404 counts, impressions, CTR, and whether `pedrochagasmaster.github.io/repforge/` or malformed URLs are already indexed. | Verify `taurifer.com` as a Domain Property via Cloudflare DNS TXT; wait 7–14 days for initial data. | **Google Search Console (Free)** — mandatory immediately. | Exact baseline organic impressions/clicks/CTR and current indexation count. |
| **2. Bing Webmaster Tools & IndexNow telemetry** | Confirms Bing / Copilot indexation and crawler health. | Import directly from verified GSC property in 2 minutes. | **Bing Webmaster Tools (Free)** — mandatory immediately. | Bing/Copilot crawl health and baseline traffic. |
| **3. Actual PT-BR & EN monthly keyword search volumes** | Prevents over-investing in zero-demand pages or mis-ordering template/calculator priorities. | Run seed clusters through Google Ads Keyword Planner (set location = Brazil / Portuguese, then US/Global / English) + inspect GSC query impressions after 30 days. | **Google Ads Keyword Planner (Free account)** + **GSC (Free)**. No paid SEO suite needed at alpha stage! | Exact ordering among P2 calculators (`calculadora volume` vs. `calculadora RIR`) and which 6–8 workout split pages launch first. |
| **4. Realistic keyword difficulty (KD) & referring-domain counts** | Quantifies link gap against Hevy, Gym WP, Hipertrofia.org, and MFIT Personal. | Spot-check top 10 SERPs manually in incognito (`gl=br&hl=pt-BR`) plus free backlink checkers (Ahrefs Webmaster Tools for own site). | **Ahrefs Webmaster Tools (Free for verified own domain)** + manual SERP review. *Do NOT buy $99–$199/mo Semrush/Ahrefs subscriptions at pre-alpha stage — disproportionate ROI.* | Expected timeline to reach Page 1 on mid/head terms (*gerador de treino*, *app de treino*). |
| **5. Live localized Brazilian SERP snapshots (mobile `São Paulo / BR`)** | Grounded web search gives strong SERP summaries, but exact local Google.com.br mobile pack/Play Store carousel positioning varies by city/device. | Run 15 manual mobile SERP checks from Brazil (`google.com.br`) before finalizing `<title>` and page angles for P1/P2 pages. | Browser in Brazil (founder's phone — Free). | Exact SERP feature mix (App Pack vs. AI Overview vs. organic blue links) per query. |
| **6. Competitor traffic estimates** | Helps size the ceiling of PT-BR vs. EN traffic pools. | Secondary priority; revisit only after Taurifer validates activation & W4 retention. | Free Similarweb/Ahrefs Traffic Checker spot checks if needed later. | Ceiling estimates for longer-term programmatic expansion. |
| **7. PostHog baseline activation & retention rates** | Establishes real conversion from `landing_viewed` → `program_activated` → `session_completed` → W4 retention. | Owner queries existing schema-1 PostHog project using `tools/build-posthog-measurement.mjs` with private founder/pilot roster. | **PostHog (already deployed)**. | Baseline conversion rate targets and funnel drop-off diagnoses. |
| **8. Organic acquisition attribution by landing page & language** | Connects SEO effort to real returning lifters rather than vanity pageviews. | Implement the 2 closed-enum telemetry properties (`entry_surface`, `referrer_class`) in `telemetry.js` + GSC/Cloudflare pairing. | **PostHog + Cloudflare RUM + GSC (all existing/free)**. | Kill/continue ROI decisions on Phase 2–3 acquisition pages. |
| **9. Cloudflare Bot Management / AI Crawler toggle & Zone HTTP logs** | Confirms whether Cloudflare is blocking `OAI-SearchBot`, `PerplexityBot`, `Claude-SearchBot`, or throttling `Googlebot`. | Owner inspects Cloudflare Dashboard (**Security → Bots** and **Analytics → Traffic**) or grants read-only `zone.analytics.read` token. | **Cloudflare Dashboard (Free plan, already active)**. | Confirmation that zero legitimate search/AI bots are blocked at edge. |
| **10. Systematic AI search citation tracking** | Measures whether ChatGPT Search, Perplexity, Gemini, Claude, and Google AI Overviews cite Taurifer after static PT-BR/EN pages + methodology launch. | Run a simple 10-prompt manual benchmark (5 PT-BR, 5 EN) monthly in a Markdown log. | **Manual monthly log (Free)** — do NOT pay for speculative "GEO/AEO tracking SaaS" tools. | AI citation lift targets in 60–90 days. |
