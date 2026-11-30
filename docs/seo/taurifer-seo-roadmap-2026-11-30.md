# Taurifer SEO & Organic Growth Roadmap, Architecture & Measurement Plan

**Date:** 2026-11-30  
**Companion Audit:** [Comprehensive SEO & Organic Growth Audit](taurifer-seo-audit-2026-11-30.md)  
**Product Stage:** Public alpha (`https://taurifer.com`, `https://studio.taurifer.com`, `origin/main` `fab95daf8`)  
**Guiding Principle:** Build a low-maintenance, product-led organic acquisition channel that attracts qualified lifters and personal trainers who actually create a program, log sessions, and return to train — without compromising Taurifer's local-first, zero-build, privacy-respecting PWA architecture or wasting engineering cycles on premature SEO busywork.

---

## Executive Summary

### Current Organic Acquisition Position
Taurifer is an exceptionally well-engineered local-first strength-training PWA, **yet it is functionally invisible in organic search today — especially in its primary market, Brazil.**
- Over the past 90 days (`2026-09-02` to `2026-11-30`), Cloudflare Web Analytics RUM logged only **`10` weighted organic search visits** from Google (`BR / mobile`) against `~160` total estimated visits (predominantly founder/internal testing and automated probes). Per [PRODUCT.md:38-39](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/PRODUCT.md#L38-L39), independent organic user adoption has not yet begun.
- `taurifer.com` exposes **one public URL** (`/`), zero crawlable internal links (`1` fragment anchor `#firstRunData`), bare `<title>Taurifer</title>`, a technical privacy disclaimer as its `<meta description>`, and **zero** Open Graph, canonical, hreflang, or JSON-LD tags.

### Greatest Constraints (All Verified Directly in Code & Live Probes)
1. **Brazilian Portuguese (`pt-BR`) is invisible to search crawlers:** [index.html:2](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/index.html#L2) hardcodes `<html lang="en">` and English markup; [i18n.js:6126-6140](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/i18n.js#L6126-L6140) swaps to Portuguese client-side via `navigator.language` on the exact same URL. Because Googlebot crawls from US IPs without Brazilian locale headers, Google indexes only English.
2. **Non-JS crawlers and live AI retrieval bots see 95 characters of empty app UI:** In raw HTML, `#firstRun` is `class="firstrun hidden" role="dialog" aria-modal="true"` ([index.html:709](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/index.html#L709)), 16 `[data-landing-fill]` nodes are empty, and `#bootSplash` hides the viewport until 46 scripts execute.
3. **Severe cold-visit mobile boot penalty:** A first-time visitor downloads **59–62 requests (`1.98 MB` wire / `9.49 MB` decoded)** — including [app.js:27915](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/app.js#L27915) unconditionally awaiting the **3.78 MB** `/assets/exercise-catalog.json?v=067` before revealing the landing page. Cloudflare RUM field data confirms **Mobile LCP p75 = `3,545 ms`** (Needs Improvement) and **Desktop INP p75 = `608 ms`** (Poor); simulated Lighthouse Slow-4G + 4× CPU takes **`16.2 seconds`** to release `#bootSplash`, **tripping the 12-second `BOOT_STALL_MS` error screen** (*"Taurifer didn't start"*)!
4. **Crawl & host hygiene broken by Cloudflare Pages SPA fallback:** `/robots.txt`, `/sitemap.xml`, and every nonexistent URL return **`HTTP 200 text/html`** (soft 404) because [scripts/build-pages-dist.mjs:22](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/scripts/build-pages-dist.mjs#L22) blocks `.txt`/`.xml` and omits `404.html`. Meanwhile `www.taurifer.com` fails DNS (NXDOMAIN) and legacy `https://pedrochagasmaster.github.io/repforge/` serves an indexable `HTTP 200` duplicate with no canonical.
5. **Trust & E-E-A-T vacuum on `taurifer.com`:** No identifiable creator/company, no contact email, no standalone `/privacidade/` URL, and Taurifer's impressive PubMed-backed methodology (`docs/plan-047-science-source-ledger.md`) is locked in private `docs/`.

### Strongest Asymmetric Opportunity
**First-hand live probes revealed a rare blue-ocean gap in Brazilian Portuguese web SEO:**
- Every major global progression-focused competitor — **Hevy** (`/pt/` 404), **StrengthLog** (`/pt/` 404), **Liftosaur** (`/pt/` 404), **Alpha Progression** (`/pt` 302→`/en/pt`), and **Boostcamp** (`/pt` serves EN canonicalized to `/`) — has **zero Brazilian Portuguese web SEO footprint**.
- Even **Gravl** (`/pt` = 200) ships **European Portuguese** (*"ginásio"*, *"o seu plano"*) instead of Brazilian Portuguese (*"academia"*, *"ficha de treino"*).
- Brazilian web leaders (`Hipertrofia.org`) have static articles with no workout app; Brazilian app leaders (`Gym WP`) lack deterministic RIR progression; Brazilian trainer platforms (`MFIT Personal`, `Tecnofit`, `Nexur`) charge monthly SaaS subscriptions with no free, local-first QR handoff.

### Overall SEO Readiness Score: **2.0 / 10 (Pre-Foundation)**
Strong product differentiation and clean code discipline, blocked almost completely from organic discovery by 5 low-to-medium-effort technical and structural fixes. Fixing those fundamentals takes days/weeks, not a rewrite, and unlocks an underserved Brazilian market immediately.

---

## Top 10 Actions (Ranked by Expected Qualified Organic Acquisition Impact)

> **Governance Reminder (Hard Rules 17 & 19):** Any user-visible UI, copy (EN & PT), telemetry schema change, or deployment config change requires owner approval before merge.

1. **Decouple the public landing page from the 9.49 MB PWA boot & fix [app.js:27915](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/app.js#L27915) eager catalog load.**
   - *Why:* Stops first-time Brazilian mobile users from hitting the 12-second `BOOT_STALL_MS` error screen (`16.2 s` on Slow-4G), cuts field Mobile LCP from `3.55 s` to `< 1.5 s`, and makes 100% of landing copy visible in raw HTML without JS.
2. **Ship canonical PT-BR static HTML at `/` and a dedicated EN mirror at `/en/` with reciprocal `hreflang`.**
   - *Why:* Unlocks 100% of Taurifer's primary Brazilian Portuguese search market (where global competitors are absent) while preserving full English parity for local-first/no-account EN searches.
3. **Fix `robots.txt`, `sitemap.xml`, `404.html`, `_headers`, `www` redirect, and the live GitHub Pages duplicate (`pedrochagasmaster.github.io/repforge/`).**
   - *Why:* Eliminates `HTTP 200 text/html` soft 404s, establishes explicit AI-search vs. AI-training crawl rules, makes browsers revalidate `/sw.js` and assets served at stable URLs, fixes `www.taurifer.com` NXDOMAIN, and consolidates authority onto `https://taurifer.com/`.
4. **Replace bare `<title>Taurifer</title>` and privacy-note `<meta description>`; add Open Graph, Twitter Cards, canonicals, and verified JSON-LD (`Organization`, `WebSite`, `WebApplication`).**
   - *Why:* Immediately improves SERP relevance, CTR, AI entity recognition, and WhatsApp/Instagram link previews (critical in Brazil).
5. **Verify Google Search Console & Bing Webmaster Tools + add 2 privacy-safe closed-enum telemetry properties (`entry_surface`, `referrer_class`) in `telemetry.js`.**
   - *Why:* Closes the blind spot between search clicks and real returning lifters (`program_activated` → `session_completed` → W4 retention) while preserving `person_profiles: "never"` and zero PII.
6. **Publish the 3 core E-E-A-T & trust pages (`/metodologia/`, `/privacidade/`, `/sobre/` + EN mirrors).**
   - *Why:* Turns Taurifer's private PubMed evidence ledger (`docs/plan-047-science-source-ledger.md`) and local-first architecture into public trust proof, fixes the privacy/telemetry copy drift, credits the creator, adds contact info, and states the Brazil CREF regulatory scope clearly.
7. **Build the 3 highest-intent PT-BR acquisition pages: `/gerador-de-treino/`, `/progressao-de-carga/`, and `/personal/` (introducing `studio.taurifer.com`).**
   - *Why:* Captures distinct bottom-of-funnel commercial intents — lifters wanting a structured program, lifters wanting deterministic progressive overload, and Brazilian personal trainers seeking a free QR/link delivery workflow (B2B2C multiplier).
8. **Publish 2 brutally honest PT-BR (+ EN) comparison pages: `/comparativo/taurifer-vs-hevy/` and `/comparativo/taurifer-vs-strong/`.**
   - *Why:* Captures proven active gym loggers experiencing Hevy/Strong routine caps or wanting automatic progression targets — the highest-activation switching cohort, with near-zero native PT-BR competition.
9. **Trim `sw.js` precache waste (remove 38 duplicate versioned+unversioned entries saving 5.11 MB raw / ~1.27 MB wire) and fix `studio.taurifer.com` CLS (`0.281`).**
   - *Why:* Faster, more reliable mobile PWA installation on cellular networks and cleaner first impression for trainers opening Studio.
10. **Launch 2 zero-login interactive PT-BR (+ EN) calculators (`/ferramentas/calculadora-rir-carga/`, `/ferramentas/calculadora-volume-treino/`) and 6–8 curated workout split pages (`/programas/...`) with 1-tap launch into Taurifer.**
    - *Why:* Product-led SEO engines that use Taurifer's actual progression/volume math, earn natural Brazilian fitness backlinks, and feed directly into program activation.

---

## Phased Implementation Roadmap

### Phase 1 — Immediate (Days 1–7): Critical Discoverability, Indexing & Boot-Stall Fixes
*Goal: Stop bleeding first-time mobile visits, eliminate soft 404s and duplicate hosts, and connect free search measurement.*

| Task | Exact Technical Scope | Owner Decision / Gate |
| --- | --- | --- |
| **1.1 Add `robots.txt`, `sitemap.xml`, `404.html`, and `_headers`** | Update [scripts/build-pages-dist.mjs:22](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/scripts/build-pages-dist.mjs#L22) (allow `.txt`, `.xml`, `_headers`; copy `robots.txt`, `sitemap.xml`, `404.html`, `_headers` into `dist/`) and `scripts/build-studio-dist.mjs` (copy `robots.txt`, `404.html`, `_headers` with `X-Robots-Tag: noindex` on `*.pages.dev`). In `robots.txt`, allow search/retrieval bots (`Googlebot`, `Bingbot`, `OAI-SearchBot`, `ChatGPT-User`, `Claude-SearchBot`, `Claude-User`, `PerplexityBot`, `Applebot`), disallow training bots (`GPTBot`, `ClaudeBot`, `Google-Extended`, `Applebot-Extended`, `CCBot`) and `/api/`, `/v1/`, and declare `Sitemap: https://taurifer.com/sitemap.xml`. Set `Cache-Control: public, max-age=0, must-revalidate` on HTML, `/sw.js`, and unversioned fonts, media, and app runtimes. Reserve year-long immutable caching for URLs that change when their bytes change, such as Studio’s versioned QR decoder path. | **Confirmed (2026-11-30):** AI training opt-out approved. |
| **1.2 Fix DNS `www`, HSTS, and retire legacy GitHub Pages duplicate** | Add proxied `www.taurifer.com` record + Cloudflare `301` redirect to `https://taurifer.com/$1`; enable `Always Use HTTPS`, Early Hints, and HSTS (`max-age=31536000`). Check Cloudflare Dashboard **Security → Bots** so AI search bots aren't blocked. **Disable legacy GitHub Pages on `pedrochagasmaster/repforge`** (confirmed retired, no active installs). Populate GitHub repo `homepage` (`https://taurifer.com`), description, and topics. | **Confirmed (2026-11-30):** GitHub Pages retired; safe to disable. |
| **1.3 Connect Google Search Console & Bing Webmaster Tools** | Verify `taurifer.com` Domain Property via Cloudflare DNS TXT; submit `https://taurifer.com/sitemap.xml`; import into Bing Webmaster Tools. | Owner DNS / account access. |
| **1.4 Remove redundant service worker downloads and take the catalog off the public landing path** | Deduplicate versioned and unversioned precache fetches while preserving offline cache aliases. Keep the public landing page outside the app boot path so rendering it does not fetch the 3.78 MB catalog. | Precache deduplication is in PR #911. Catalog work depends on the public landing and app entry split below. |


The catalog is required before app boot resolves saved-state replicas, normalizes programs, or replays journals. The [catalog recovery browser contract](../../test/catalog-metric-program-browser.mjs) checks that missing or corrupt catalog data leaves saved state untouched. To take the catalog off the critical path for public visits, render the static landing page without starting the app, as outlined in Phase 2. Measure that the landing page makes no catalog request before entry and verify that app entry still requires a valid catalog, including offline boot, setup links, and install transfer.

### Phase 2 — Next 30 Days: Bilingual Static Foundation, Metadata & Core Trust Pages
*Goal: Make PT-BR and EN public surfaces fast (<1.5 s Slow-4G LCP), fully readable without JS, entity-verified, and measurably attributed.*

| Task | Exact Technical Scope | Owner Decision / Gate |
| --- | --- | --- |
| **2.1 Static-HTML-first PT-BR Landing (`/`) + EN Landing (`/en/`)** | Make `/` render static PT-BR HTML visibly inside `<main>` (remove `class="hidden"` and `role="dialog"` from public landing; pre-populate the 16 `data-landing-fill` values via a deterministic generator script matching `progression-engine.js` & `effort-calibration.js`; split ~15–20 KB landing CSS from 843 KB `styles.css`; lazy-load the 46 app scripts only when a returning user is detected in `localStorage` / `#setup=` / `#r=` OR when the visitor taps a CTA). Publish matching static EN landing at `/en/`. Add reciprocal `hreflang="pt-BR"`, `hreflang="en"`, `hreflang="x-default"` and a visible PT/EN toggle. Fix missing `data-i18n` on `#onbEditorTitle` ([index.html:662](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/index.html#L662)) and add localized `alt` text on `paste-review-*.webp` ([index.html:866](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/index.html#L866)). | **Confirmed (2026-11-30):** PT-BR/EN `<title>`, `<meta description>`, and category kicker approved. Visual OG image & final rendered UI still pass fidelity gate (Hard Rule 19). |
| **2.2 Ship JSON-LD, Open Graph, and Privacy-Safe Attribution** | Embed verified `Organization` (with `pchagas96@gmail.com`) + `WebSite` + `WebApplication` JSON-LD on `/` and `/en/`; add `og:*` / `twitter:card` tags + localized 1200×630 OG cards. Add closed-enum `entry_surface` and `referrer_class` to `telemetry.js` (`landing_viewed` / `app_boot`) using `sessionStorage` handoff from static pages. Also fix `docs/measurement/live-privacy-findings-2026-10-29.md` §1 (`$process_person_profile: false`) and PostHog `anonymize_ips: true`. | **Confirmed (2026-11-30):** `entry_surface` and `referrer_class` approved (Hard Rule 7). PostHog project settings remain an owner UI action. |
| **2.3 Publish Core E-E-A-T Pages (`/metodologia/`, `/privacidade/`, `/sobre/` + EN mirrors)** | Translate `docs/plan-047-science-source-ledger.md` & Capacity/RIR progression rules into `/metodologia/` (with PubMed links and `dateModified`). Publish canonical `/privacidade/` reconciling masked session recording wording between `landing.faq.data.a1` and `privacy.telemetry.body`. Publish `/sobre/` with contact email `pchagas96@gmail.com`, philosophy, and explicit Brazil CREF non-prescription disclaimer. (Note: Cloudflare `email_obfuscation` is currently `on` — consider toggling off or verifying clean crawlability of `mailto:pchagas96@gmail.com`.) | **Confirmed (2026-11-30):** Contact email `pchagas96@gmail.com`. Optional: confirm whether to also link `pedroandrietta.com` and review final page prose before merge. |
| **2.4 Fix `studio.taurifer.com` CLS (`0.281`) & preview header** | Render immediate static layout frame in `studio/index.html` to bring CLS < 0.05; protect `taurifer-studio.pages.dev` with Cloudflare Access or `X-Robots-Tag: noindex`. | Standard PR + Studio browser tests. |

### Phase 3 — Next 90 Days: High-Intent Acquisition Pages & Product-Led SEO
*Goal: Capture bottom-of-funnel Brazilian lifters, active switchers, and personal trainers, and validate real activation before scaling.*

| Task | Exact Technical Scope | Validation Dependency |
| --- | --- | --- |
| **3.1 Launch 3 Commercial Feature/Audience Pages (PT-BR + EN)** | `/gerador-de-treino/` (`/en/workout-generator/`), `/progressao-de-carga/` (`/en/progressive-overload/`), and `/personal/` (`/en/trainers/` linking to `studio.taurifer.com`). Deep-link CTAs straight into the relevant onboarding path (e.g., `?start=build` or `sessionStorage` intent flag without polluting indexed canonical URLs). | Validate PT-BR query volumes via free Google Ads Keyword Planner + first 30d GSC data. For `/personal/`, align launch with `relay.taurifer.com` public creates being enabled. |
| **3.2 Launch 2 Honest Competitor Comparison Pages (PT-BR + EN)** | `/comparativo/taurifer-vs-hevy/` and `/comparativo/taurifer-vs-strong/` (+ `/en/compare/...`). Include transparent test date, verified free-tier limits, honest "where Hevy/Strong are better" section (social, Watch/Wear OS, cloud sync, native store), and "where Taurifer is better" section (deterministic RIR targets, no account, unlimited free core). | Manual verification of current Hevy/Strong BR free tiers on publish date. |
| **3.3 Launch 2 Interactive Calculators (PT-BR + EN)** | `/ferramentas/calculadora-rir-carga/` (RIR & working-load / progression estimator) and `/ferramentas/calculadora-volume-treino/` (weekly fractional muscle volume planner citing Pelland et al. PMID 41343037). Zero login, <30 KB static HTML + vanilla JS, direct CTA into Taurifer. | Confirm top calculator demand in Brazil via Keyword Planner; owner approves copy/math framing (`CONTEXT.md` terminology). |
| **3.4 Launch 6–8 Curated Workout Split Templates (PT-BR first)** | `/programas/` hub + 6–8 flagship pages (e.g., `upper-lower-4-dias`, `ppl-3-e-6-dias`, `full-body-3-dias`, `upper-lower-full-body-5-dias`, `treino-em-casa-halteres`, `forca-e-hipertrofia-4-dias`), each showing weekly muscle sets, progression rules, and a 1-tap `#setup=v4...` or generator-preset launch button. | Strictly capped at 6–8 deep pages; measure `template` → `program_activated` → `session_completed` before expanding. |
| **3.5 Earn Genuine Off-Site & AI Search Citations** | Update `pedroandrietta.com` with contextual link to `taurifer.com`. After alpha opens ([docs/backlog.md:99](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/docs/backlog.md#L99)), share real product write-ups/tools organically in Brazilian communities (`r/Maromba`, TabNews), indie engineering communities (local-first PWA write-up / Show HN for EN wedge), and trainer field-test showcases (Plan 086 slice 7). | Strictly post-alpha-open, authentic, non-spammy, zero fabricated user claims. |

### Phase 4 — Longer Term (Post-Alpha / Evidence-Gated): Scalable Distribution
*Only execute after Phase 3 proves organic users activate and retain past Week 4 (`session_completed` in days 22–28).*

1. **Gated Pilot: Curated 128-Exercise PT-BR Library (`/exercicios/[slug]/`)**
   - **Hard Prerequisites (ALL 3 mandatory before writing 1 page):**
     1. Legal/provenance review of `assets/exercise-catalog.json` completed ([scripts/build-pages-dist.mjs:13-14](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/scripts/build-pages-dist.mjs#L13-L14)).
     2. Owner PT-BR name approval (`#315`) completed for the pilot set ([docs/backlog.md:16](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/docs/backlog.md#L16)).
     3. Media licensing confirmed for public web pages ([NOTICE.md:44-58](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/NOTICE.md#L44-L58) Gym visual terms vs. Taurifer's 96 licensed illustrations).
   - **Scope:** Pilot **only the 128 core generator exercises** first — enriched with Taurifer's unique biomechanical taxonomy (primary/secondary muscles, joint actions, stability, ROM, progression role, and 1-tap "use in a program"). Never dump 1,345 unreviewed/media-less pages.
2. **CREF-Reviewed Pillar Guides (3–5 deep PT-BR guides):** Only after a CREF-registered physical education professional is on board ([PRODUCT.md:92-95](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/PRODUCT.md#L92-L95)), publish authoritative guides on *progressão de carga dupla*, *como estimar RIR na prática*, and *planejamento de volume semanal por músculo*.
3. **Selective EN Expansion:** Mirror winning PT-BR templates/tools into `/en/` only for clusters showing proven activation and backlink traction.

---

## Proposed Website Architecture (Coexisting Seamlessly with the No-Build PWA)

### Why We Do NOT Move the PWA to `/app/`, Do NOT Add a Marketing Subdomain, and Do NOT Add a Framework
- Moving the PWA away from `/` would risk breaking existing `manifest.webmanifest` (`start_url: "./index.html"`, `scope: "./"`), `sw.js` root scope, `#setup=v4...` / `#r=...` incoming links, `repforge_setup_v1` cookie path (`/`), and `taurifer.com/v1/*` install-transfer origin rules.
- Creating `www.` or `blog.taurifer.com` splits domain authority and adds deployment overhead.
- Adding Astro/Next.js violates `AGENTS.md`'s no-build / no-root-deps boundary.

### Recommended Clean Static Architecture (All on `https://taurifer.com`, Assembled by `scripts/build-pages-dist.mjs`)

```text
https://taurifer.com/                              ← Canonical PT-BR static landing (progressive-enhanced PWA root!)
  ├── /gerador-de-treino/                          ← PT-BR Program Generator acquisition page
  ├── /progressao-de-carga/                        ← PT-BR Progressive Overload & RIR Tracker page
  ├── /personal/                                   ← PT-BR Personal Trainer page (links → studio.taurifer.com)
  ├── /metodologia/                                ← PT-BR Science & Progression Methodology (PubMed citations)
  ├── /privacidade/                                ← PT-BR Canonical Privacy & Local-First Policy
  ├── /sobre/                                      ← PT-BR About, Creator, Contact & CREF Scope
  ├── /comparativo/
  │     ├── /comparativo/taurifer-vs-hevy/         ← Honest PT-BR Hevy comparison
  │     └── /comparativo/taurifer-vs-strong/       ← Honest PT-BR Strong comparison
  ├── /ferramentas/
  │     ├── /ferramentas/calculadora-rir-carga/    ← Interactive RIR & load progression calculator
  │     └── /ferramentas/calculadora-volume-treino/← Interactive weekly hypertrophy volume planner
  ├── /programas/                                  ← Curated PT-BR split hub (6–8 deep templates, Phase 3)
  │     ├── /programas/upper-lower-4-dias/
  │     ├── /programas/full-body-3-dias/
  │     └── ... (6–8 total, each with 1-tap launch into Taurifer)
  │
  ├── /en/                                         ← Canonical EN static landing (hreflang="en")
  │     ├── /en/workout-generator/
  │     ├── /en/progressive-overload/
  │     ├── /en/trainers/
  │     ├── /en/methodology/
  │     ├── /en/privacy/
  │     ├── /en/about/
  │     ├── /en/compare/taurifer-vs-hevy/
  │     ├── /en/compare/taurifer-vs-strong/
  │     └── /en/tools/rir-load-calculator/         ← Mirror winning PT-BR tools only
  │
  ├── /robots.txt                                  ← Explicit search + AI-search allow, /api/ & /v1/ disallow, Sitemap
  ├── /sitemap.xml                                 ← Canonical indexable URLs only, accurate <lastmod>, xhtml:link hreflang
  ├── /404.html                                    ← True HTTP 404 page (stops Cloudflare Pages soft-404 fallback!)
  └── /_headers                                    ← Revalidate HTML, sw.js, and assets at stable URLs

https://studio.taurifer.com/                       ← Remains separate static PWA, meta robots="noindex" (app workspace)
https://www.taurifer.com/*                         ← 301 Redirect → https://taurifer.com/$1
https://pedrochagasmaster.github.io/repforge/      ← Disable GitHub Pages (confirmed retired, 2026-11-30)
```

### How `/` Serves Both Instant Static SEO AND the Existing PWA Seamlessly
1. **Inline `<head>` check (<1 KB):** Inspects `localStorage.getItem("repforge_v1")` (returning user/installed PWA) and `location.hash` (`#setup=` or `#r=` incoming link).
   - **If returning user or `#setup=`/`#r=` link:** Immediately shows `#bootSplash` and dynamically appends the app stylesheets + 46 app scripts (preserving 100% of existing PWA boot, offline SW behavior, `#setup=`/`#r=` handling, and `repforge_v1` storage!).
   - **If first-time visitor or search/AI crawler:** Never shows `#bootSplash`, never fetches `exercise-catalog.json` or the 46 app scripts! Browser renders pure, lightweight static PT-BR HTML (`<main>`, single `<h1>`, ~15–20 KB landing CSS, preloaded `plexsans.woff2`) in **< 1.0 s on Slow-4G**.
2. **On CTA tap (`Montar meu treino` / `Acompanhar meu treino atual`):** Saves `entry_surface` in `sessionStorage`, loads the PWA shell smoothly (or starts preloading on idle/hover), and launches onboarding.
3. **Navigation Separation:** Public acquisition pages share a calm, minimal top bar (`Taurifer` logo, `Como funciona`, `Metodologia`, `Personal`, `PT / EN`, `Montar treino` CTA) and clean footer (`Gerador`, `Progressão`, `Ferramentas`, `Programas`, `Comparativos`, `Personal`, `Metodologia`, `Privacidade`, `Sobre`). **None of this navigation ever appears inside the active gym-floor PWA screens (`Today`, `Workout`, `Progress`, `History`, `Program`).**
4. **Service Worker Boundary (`sw.js`):** Static acquisition pages under `/en/`, `/gerador-de-treino/`, `/metodologia/`, etc., are **excluded from `sw.js` `ASSETS` precache** (keeping the offline PWA cache lean!) and bypass the app-shell navigation fallback so they always fetch fresh HTML cleanly.

---

## Measurement Plan

### Cohort Discipline (Mandatory Across All Readings)
Per [docs/measurement/posthog-measurement-setup.md:28-32](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/docs/measurement/posthog-measurement-setup.md#L28-L32), every organic report must strictly separate three cohorts:
1. **Confirmed Founder / Internal** (`internalInstallationIds`) — **excluded** from organic acquisition metrics.
2. **Confirmed Independent Alpha Testers** (`pilotInstallationIds`) — tracked separately for product validation.
3. **Unclassified Organic Installations** (`referrer_class` ∈ `{search_google, search_bing, search_other, ai_search}`) — evaluated for organic acquisition & retention, never pooled with internal traffic.

### Baseline Metrics & Target Signals

| Metric | Current Verified Baseline (2026-11-30) | Data Source | 30-Day Signal (Post Phase 1–2) | 90-Day Target Signal (Post Phase 3) |
| --- | --- | --- | --- | --- |
| **Indexable PT-BR public URLs** | `0` (`/` is EN JS-only; `/robots.txt` & `/sitemap.xml` return 200 HTML) | GSC + Live HTTP | `8` clean PT-BR + EN core pages indexed; `0` soft-404 errors | `18–25` high-value pages indexed; ≥90% valid index coverage |
| **Field Mobile LCP (p75)** | `3,545 ms` (Needs Improvement) | Cloudflare RUM | **≤ 2,000 ms** (Good) | **≤ 1,800 ms** (Good) |
| **Lab Slow-4G Boot / Reveal** | `16,211 ms` (trips 12s stall error!) | Playwright Slow-4G + 4× CPU | **≤ 2,000 ms** (`0` stall timeouts) | **≤ 1,500 ms** |
| **Non-branded PT-BR Organic Impressions / Clicks** | Unmeasured (`~10` weighted Google visits in 90d RUM) | GSC (BR / PT) | First non-branded PT-BR impressions on brand, local-first, generator, overload terms | Steady MoM impression & click growth across P1/P2 clusters (evaluate against actual Keyword Planner baseline) |
| **Landing → App Entry Rate** | Unmeasured by source | PostHog `landing_viewed` → `onboarding_started` by `entry_surface` | Baseline established per `entry_surface` | ≥15–25% of commercial landing visitors start onboarding (tools/templates tracked separately) |
| **Organic Activation Rate** | `0` confirmed | PostHog `onboarding_started` → `program_activated` → `first_set_logged` | End-to-end funnel verified with zero schema errors | Identify top-2 converting `entry_surface` pages (prioritize `first_set_logged` & `session_completed`, not raw visits!) |
| **Organic W1 & W4 Retention** | `0` confirmed | PostHog repeat `session_completed` (days 1–7 & 22–28) | First mature W1 cohort read | Organic cohort W1/W4 retention comparable to or better than direct alpha testers |
| **AI Search Brand Citations** | `0 / 10` prompts | Monthly 10-prompt manual log (5 PT-BR, 5 EN) | Crawlable & accurately summarized when asked by brand name | Cited organically in ≥2 of 10 niche/PT-BR prompts (*local-first workout tracker*, *app treino sem conta*, *alternativa Hevy*) |

### Continue / Pivot / Abandon Decision Rules (Evaluated at Day 30, Day 60, Day 90)
- **Phase 1–2 (Technical & Static PT-BR/EN Foundation):** Non-negotiable hygiene — **continue until 100% green** (0 soft 404s, Mobile LCP < 2.0 s, PT-BR & EN indexed).
- **Commercial Pages (`/gerador-de-treino/`, `/progressao-de-carga/`, `/personal/`, Comparisons):** Evaluate at **Day 90** (after ≥60 days indexed).
  - *Continue & double down* on any page type producing qualified `program_activated` / `first_set_logged` users (or real `studio.taurifer.com` launches from `/personal/`).
  - *Revise copy/angle* if impressions > 500/mo but CTR < 2% or onboarding start rate < 5%.
  - *Pause expansion* on any cluster producing traffic with < 2% activation after two iterations.
- **Interactive Calculators & Curated Templates:** Evaluate at **Day 90–120**. Expand from 2 calculators / 6–8 templates ONLY if initial utilities earn measurable organic visits + ≥5% app entry rate or genuine third-party links.
- **128-Exercise Programmatic Library Pilot:** **Do NOT start** until legal provenance + `#315` PT-BR approval + media licensing gates are 100% cleared AND Phase 3 proves organic users retain past Week 1.

---

## What Not To Do (Resource-Waste & Principle Guardrails)

At public-alpha stage with a solo founder, every hour spent on low-leverage SEO steals directly from product quality and alpha learning. **Explicitly reject all of the following:**

1. **Do NOT generate 1,345 programmatic exercise pages right now.** ~1,217 lack approved PT-BR names ([docs/backlog.md:16](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/docs/backlog.md#L16)), catalog legal provenance is still open ([scripts/build-pages-dist.mjs:13-14](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/scripts/build-pages-dist.mjs#L13-L14)), 644 have no media, and Gym visual assets are 180×180 licensed thumbnails ([NOTICE.md:44-58](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/NOTICE.md#L44-L58)). Shipping thin mixed-language pages risks Google scaled-content-abuse penalties and legal exposure.
2. **Do NOT publish generic AI-written fitness blog posts** (*"10 dicas para ganhar massa muscular"*, *"O que é creatina"*) to inflate indexed page count. Brazilian portals (`Hipertrofia.org`, `Tua Saúde`) already dominate generic info queries, and such visitors rarely convert into structured workout trackers.
3. **Do NOT migrate to Next.js, Astro, WordPress, or a separate marketing domain.** Plain static HTML files assembled by `scripts/build-pages-dist.mjs` solve 100% of Taurifer's SEO and Core Web Vitals issues with zero build frameworks, zero root `package.json`, and zero authority split.
4. **Do NOT index private workout logs, user-generated `#setup=` links, `#r=` relay links, or `studio.taurifer.com` workspaces.** Preserves Taurifer's local-first privacy constitution and prevents index bloat.
5. **Do NOT waste time on `llms.txt`, keyword density tools, semantic-score plugins, toxic-backlink disavow files, or `FAQPage` schema chasing Google SERP accordions.** None produce measurable organic acquisition for an early-stage product (and Google deprecated standard `FAQPage` rich results).
6. **Do NOT buy $99–$199/mo SEO suites (Ahrefs, Semrush) or "AI Visibility / GEO tracking" subscriptions yet.** Free Google Search Console, Bing Webmaster Tools, Google Ads Keyword Planner, Cloudflare Web Analytics, Ahrefs Webmaster Tools (free for own domain), and PostHog cover 100% of alpha-stage measurement needs.
7. **Do NOT stuff SEO copy, H1 headers, or marketing footers into the gym-floor workout screens.** Keep public acquisition pages and the focused mobile logging interface strictly separated.
8. **Do NOT fabricate testimonials, star ratings (`aggregateRating`), user counts, Pro pricing promises, or "AI personal trainer / coach" claims.** Violates both Google's structured-data/spam policies, Taurifer's truth-over-fluency brand constitution ([PRODUCT.md:248-281](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/PRODUCT.md#L248-L281)), and Brazil's CREF exercise-prescription regulation ([PRODUCT.md:92-95](https://github.com/pedrochagasmaster/repforge/blob/fab95daf8e95d97b24fe091a676f4ba9d5558086/PRODUCT.md#L92-L95)).
9. **Do NOT chase ultra-competitive English head terms (`"workout tracker"`, `"strength training app"`) before winning Brazilian Portuguese and niche EN local-first/no-account queries.** Win the uncontested PT-BR beachhead first.
