# PWA Production Extension Landing Page & Documentation Site Plan

## Goal

Transform the existing offline Progressive Web App (`index.html`, `manifest.webmanifest`, `sw.js`, `scripts/build-pwa.js`, and shared `src/` modules) into the official **Shader Avatar** one-stop landing page, interactive try-before-you-install WebGL2 demo, and offline-capable documentation & privacy hub for prospective extension users across Chrome/Edge/Brave/Arc, Firefox, and Safari—while preserving zero external runtime dependencies, subpath-safe GitHub Pages portability, offline installability, WCAG 2.2 AA accessibility, and zero regressions to the existing browser extension targets.

## Scope

### In Scope

- **Landing Page & Conversion Hub (`index.html`)**:
  - Top navigation (`<header>` + `<nav aria-label="Primary">`) linking to **Live Demo** (`./index.html#demo`), **Install** (`./index.html#install`), **Docs** (`./docs.html`), and **Privacy** (`./privacy.html`), alongside the existing PWA header controls (`#offline-badge`, `#install-btn` "Install App", `#update-btn` "Reload to update").
  - Hero section with a clear value proposition (*100% client-side WebGL2 audio-reactive video/audio avatars for browser calls — zero OS drivers, zero telemetry*), primary **Install Extension** CTA (auto-highlighted for the visitor's detected browser), **Try Live Demo**, and **Read Docs** actions.
  - **Browser Marketplace Install Hub (`#install`)**: Cards for all 4 marketplaces driven from `src/site-config.js` — Chrome Web Store (Chrome, Brave, Arc, Opera, Vivaldi), Firefox Add-ons / AMO (`140.0+`), Apple App Store for Safari (`16.4+` macOS & iOS/iPadOS), and Microsoft Edge Add-ons — supporting per-store `status: "coming-soon" | "live"` so unpublished stores render a clean `"Coming Soon"` badge and link to `./docs.html#install-local` (never dead `#` links) and flip to live HTTPS marketplace links with a single config edit.
  - **Interactive "Try Before You Install" Live WebGL2 Sandbox (`#demo`)**: Preserve the existing 3-shader interactive WebGL2 showcase (**Sonic Horizon** including *Midnight Moon*, **Singularity**, **Voice Orb**), shared `#audio-bar` (**Mic / Input** + **Device / Tab**), optional `#camera-bar` with **Privacy Blur**, WAI-ARIA `tablist`/`tab`/`tabpanel` (`#tab-horizon`, `#tab-singularity`, `#tab-voice`), Fullscreen (`F`), Pause (`P`), Reduce Motion, keyboard canvas controls, and `#shortcuts-toggle`. Add a concise callout framing the sandbox as the exact shader engine used in the extension, plus a **Custom AI Mode** overview card highlighting the extension's 4th mode (BYOK / local Ollama GLSL generation with automatic compile-error repair & GLSL editor) linking to `./docs.html#custom-ai`.
  - **How It Works, Feature Highlights & Call Platform Compatibility (`#features`, `#compatibility`)**: 3-step onboarding summary; breakdown of all 4 avatar modes, two call modes (*Replace Default Camera* with live On/Off switching without refreshing, and *Virtual Device Only*), three mic modes (*Clean Passthrough*, *Studio Voice*, *Mute/Standby*), hardware-enforced camera blur (`TEXTURE3`), portable `.json` profiles (excluding API keys), and supported web call platforms (Google Meet, Zoom Web, Microsoft Teams Web, Discord Web, Slack Huddles, Jitsi Meet, Gather, any HTTPS WebRTC app) with an honest note on desktop clients.
  - **Privacy & Trust Summary (`#privacy-summary`)** and **Site Footer (`<footer class="hint" role="contentinfo">`)** retaining the canvas interaction hint and `#shortcuts-toggle` while adding site links and extension version (`v1.0.0`).
- **Full Extension Documentation Page (`docs.html`)**:
  - Shares site navigation, `styles/site.css`, PWA controls, and footer.
  - Sticky section Table of Contents (`<nav aria-label="Documentation sections">`) and accessible instant client-side search (`#docs-search`, clear button, polite `#docs-search-status` live region, empty-state reset) powered by `src/docs-search.js`.
  - Complete deep-linkable documentation covering:
    1. `#getting-started` (install, pin toolbar icon, first call in 60s, WebRTC `getUserMedia` test page)
    2. `#browsers` (Chrome/Brave/Arc/Edge, Firefox `140+` + *Grant Call Site Access*, Safari `16.4+` macOS & iOS/iPadOS, plus `#install-local` developer/sideload summary)
    3. `#avatars` (Voice Orb + silence dimming, Singularity, Sonic Horizon + Midnight Moon, live controls, Pause vs. Avatar Off, Resolution/FPS, standalone full-tab preview `popup.html?standalone=1`)
    4. `#custom-ai` (BYOK Gemini/OpenAI/Anthropic & local Ollama setup in *Setup & Privacy*, prompt writing, GLSL ES 3.00 validator & 2-retry auto-repair, View/Edit GLSL & Revert)
    5. `#call-modes` (Replace Default Camera vs. Virtual Device Only, live mid-call toggle, Clean Passthrough / Studio Voice / Mute, device pickers, background-tab keep-alive)
    6. `#camera-privacy` (camera off by default, hardware-enforced blur before custom shaders sample `u_cameraTex`, 5 blend modes, immediate LED teardown)
    7. `#profiles` (portable `.json` export/import, synced vs. local-only storage, zero API key leakage, inline two-step Reset Defaults)
    8. `#permissions` (plain-English breakdown of `storage`, `optional_host_permissions`, and `https://*/*` content scripts)
    9. `#shortcuts` (keyboard shortcuts & WCAG 2.2 AA accessibility features)
    10. `#troubleshooting` & `#faq` (actionable solutions for common call, permission, audio, GPU, Safari/Firefox, and Custom AI issues)
- **Public Store-Ready Privacy Policy Page (`privacy.html`) & Store Copy Sync**:
  - Dedicated `./privacy.html` page hosted inside the PWA bundle (`dist/pwa/privacy.html`) giving Chrome Web Store, Firefox AMO, Apple App Store, and Edge Add-ons a clean HTTPS Privacy Policy URL.
  - Fixes the naming discrepancy flagged in `PUBLISHING.md` across `privacy.html`, `store/privacy-policy.html`, and `store/PRIVACY_POLICY.md` so all four modes (*Voice Orb, Singularity, Sonic Horizon & Custom*) are consistently named, and covers Chrome Web Store Limited Use, Firefox `data_collection_permissions` (`none`), Apple App Privacy (`Data Not Collected`), and Support URL.
- **Shared Stylesheet & Dependency-Injected Site Modules**:
  - `styles/site.css` (WCAG 2.2 AA dark-theme stylesheet shared across `index.html`, `docs.html`, and `privacy.html`, maintaining fluid reflow, no fixed `width: 800px;`, `#fde047` `:focus-visible`, `@media (forced-colors: active)`, and `@media (prefers-reduced-motion: reduce)`).
  - `src/site-config.js` (single source of truth for store listings, version, support URL, supported call platforms, avatar mode metadata, `detectBrowserTarget(navigatorObj)`, and `resolveStoreAction(listing)`).
  - `src/site-ui.js` (dependency-injected shared shell controller wiring `createPwaController`, rendering browser-aware install cards, and marking active nav state).
  - `src/docs-search.js` (dependency-injected client-side docs search/filter logic and DOM controller).
- **Multi-Page Offline PWA Manifest, Service Worker & Build Audit Updates**:
  - `manifest.webmanifest`: Update branding (`name: "Shader Avatar — Extension & Docs"`, `short_name: "Shader Avatar"`, updated `description`), keep `./`-relative paths, keep `#horizon` / `#singularity` / `#voice` shortcuts, and add a **Documentation** shortcut (`./docs.html`).
  - `sw.js`: Precache `./docs.html`, `./privacy.html`, `./styles/site.css`, `./src/site-config.js`, `./src/site-ui.js`, and `./src/docs-search.js`; fix multi-page navigation runtime caching so network navigation responses cache under their own normalized URL (without search/hash) rather than overwriting cached `./index.html`, while preserving offline fallback to `./index.html` for unknown routes.
  - `scripts/build-pwa.js`: Extend `auditPwa()` to audit all precached HTML pages (`index.html`, `docs.html`, `privacy.html`) and `styles/site.css` for required PWA metadata, subpath-safe `./`-relative URLs/imports/stylesheets, transitive module graph precaching across all pages, and `manifest.webmanifest` shortcuts (`#horizon`, `#singularity`, `#voice`, `./docs.html`).
- **Workflow & Documentation Sync**:
  - Update `.github/workflows/deploy-pages.yml.disabled` with the new test suites and `deno check` modules (keeping the `.disabled` suffix until Luke explicitly decides to activate GitHub Pages deployment, with an explicit go-live note).
  - Update `PUBLISHING.md`, `README.md`, `INSTALL.md`, and `PRODUCT_VISION.md` to document the new landing page, documentation hub, and hosted `./privacy.html` URL.
- **Automated Deno Test Suites**:
  - New `tests/site-config.test.js`, `tests/site-ui.test.js`, and `tests/docs-search.test.js`, plus updates to `tests/accessibility.test.js`, `tests/pwa-package.test.js`, `tests/pwa-service-worker.test.js`, and `tests/github-pages.test.js`.

### Out of Scope

- Implementing Custom AI live LLM generation, persistent settings, or `?clean=1` Clean Feed inside the PWA (supersedes/defers [pwa-extension-parity.plan.md](./pwa-extension-parity.plan.md) for this milestone; Custom AI and WebRTC injection remain browser extension features documented and showcased on the site).
- Modifying browser extension runtime/packaging code (`extension/`, `src/extension/`, `scripts/build-extension.js`, `scripts/build-firefox.js`, `scripts/package-cws.js`, `scripts/build-safari.js`, `dist/cws/`, `dist/firefox/`, `safari/`).
- Adding external CSS frameworks, JS bundlers, npm dependencies, remote web fonts, analytics/telemetry scripts, or a backend server.
- Publishing/submitting to extension marketplaces or activating `.github/workflows/deploy-pages.yml` automatically (store URLs flip in `src/site-config.js` as listings go live; workflow activation remains a deliberate user-triggered step).

---

## Architecture & Key Technical Decisions

### 1. Three-Page Static Multi-Page PWA (`index.html`, `docs.html`, `privacy.html`)

A three-page static structure outperforms a monolithic single HTML file for prospective users and store reviewers alike:
- `./index.html` stays fast and conversion-focused (hero, browser install cards, live WebGL2 sandbox, features, compatibility, trust summary).
- `./docs.html` provides a clean, bookmarkable, deep-linkable documentation hub with sticky navigation and instant client-side search.
- `./privacy.html` gives Chrome Web Store, Firefox Add-ons (AMO), Apple App Store, and Microsoft Edge Add-ons a standalone, reviewer-friendly HTTPS Privacy Policy URL.
All three pages use strictly `./`-relative links and are precached in `sw.js` so the entire site works offline after first load.

### 2. Shared Stylesheet (`styles/site.css`) & Existing Test Contract Alignment

Extract the existing inline CSS from `index.html` into `./styles/site.css` so all three pages share a single WCAG 2.2 AA dark-theme design system (`#0b0d12` background, fluid `width: 100%; max-width: ...` layout with no fixed `width: 800px;`, `#fde047` `:focus-visible` outlines, `@media (forced-colors: active)`, and `@media (prefers-reduced-motion: reduce)`). Update `tests/accessibility.test.js` (which currently extracts `<style>` inline from `index.html`) to audit `styles/site.css` alongside all three HTML pages, and extend `auditPwa()` to verify linked stylesheets are `./`-relative and precached.

### 3. Preserving `index.html` Shader & Sandbox Contracts

Keep a single `<script type="module">` block in `index.html`, keep `#audio-bar` and `#camera-bar` positioned before `#controls-horizon`, `#controls-singularity`, and `#controls-voice`, and preserve all existing shader tab/control IDs and uniform bindings so `tests/shader-contract.test.js` continues to pass unchanged. Ensure single-key shortcuts (`1`–`3`, `F`, `P`) ignore keystrokes when focus is inside `<input>`, `<textarea>`, or `<select>` elements.

### 4. Centralized Store Config & Browser Detection (`src/site-config.js`, `src/site-ui.js`)

Centralize all extension marketplace entries, version (`1.0.0`), support URL, supported call platforms, and avatar mode metadata inside `src/site-config.js`:
- `detectBrowserTarget(navigatorObj)`: Pure, dependency-injected UA check recognizing **Edge** (`Edg/`), **Firefox** (`Firefox/`), **Safari** (`Safari/` without `Chrome`/`Chromium`/`Edg`), **Chromium** (Chrome, Brave, Arc, Opera, Vivaldi), and falling back safely to `"unknown"` when `navigatorObj` or `userAgent` is missing or unrecognized.
- `resolveStoreAction(listing)`: Strictly accepts only `https://` URLs when `listing.status === "live"`, otherwise returns a `"Coming Soon"` badge state linking safely to `./docs.html#install-local` so no dead `#` or unsafe scheme (`javascript:`, `http:`) links ever render.
- `src/site-ui.js`: Wires `createPwaController`, marks the active navigation item (`aria-current="page"`), and renders browser-recommended install cards inside `#install` and hero CTA slots.

### 5. Accessible Client-Side Docs Search (`src/docs-search.js`)

Provide zero-dependency multi-term case-insensitive search across `<section data-doc-section>` elements in `docs.html`:
- Matches all whitespace-separated query terms literally (no raw `RegExp` construction from user input).
- Toggles native `hidden` on non-matching sections and matching ToC links.
- Exposes a clear button, an empty-state message with a reset button when zero sections match, and polite result-count announcements via `#docs-search-status` (`role="status"`, `aria-live="polite"`).

### 6. Multi-Page Service Worker Navigation Caching Fix (`sw.js`)

The existing `sw.js` navigation handler previously stored network fetches under `indexUrl` (`cache.put(indexUrl, response.clone())`). In a multi-page PWA, fetching `./docs.html` or `./privacy.html` on a cache miss must **not** overwrite cached `./index.html`:
- Compute a normalized navigation cache key (`new URL(url.pathname, scopeUrl).href`, stripping query string and hash) so each page caches under its own URL.
- On network failure, return the cached page match (with `{ ignoreSearch: true }`), falling back to cached `./index.html` (or `503 Offline` if uncached) for unknown routes.
- Add `./docs.html`, `./privacy.html`, `./styles/site.css`, `./src/site-config.js`, `./src/site-ui.js`, and `./src/docs-search.js` to `PRECACHE_ASSETS`.

### 7. Privacy Policy Single-Source Consistency

Fix the naming discrepancy noted in `PUBLISHING.md` across `privacy.html`, `store/privacy-policy.html`, and `store/PRIVACY_POLICY.md` so all four avatar modes (**Voice Orb, Singularity, Sonic Horizon & Custom**) are consistently named. Cover Chrome Web Store Limited Use, Firefox `data_collection_permissions` (`none`), Apple App Privacy (`Data Not Collected`), and a public Support URL across both policy pages, and document `./privacy.html` in `PUBLISHING.md` as the public HTTPS Privacy Policy URL once hosted.

---

## Ordered Implementation Steps

1. **Create `src/site-config.js`**: Define store listings (Chrome Web Store, Firefox Add-ons, Apple App Store / Safari, Microsoft Edge Add-ons), version, support URL, supported call platforms, avatar mode metadata, `detectBrowserTarget()`, and `resolveStoreAction()`.
2. **Create `src/site-ui.js` and `src/docs-search.js`**: Implement the dependency-injected shared shell controller (PWA header wiring, active nav state, browser-aware install cards) and client-side documentation search/filter controller.
3. **Create `styles/site.css`**: Migrate and expand the existing WCAG 2.2 AA dark-theme stylesheet for landing page sections, browser install cards, interactive demo framing, sticky documentation layout, and privacy policy page typography.
4. **Update `index.html`**: Convert into the one-stop landing page with primary nav, hero, `#install` marketplace hub, `#demo` interactive WebGL2 sandbox (preserving all shader contract IDs, uniform bindings, single `<script type="module">`, and input-safe shortcuts), `#features`, `#compatibility`, `#privacy-summary`, and updated footer linking `./styles/site.css`.
5. **Create `docs.html`**: Add shared shell, sticky section ToC, instant search (`#docs-search`), and complete deep-linkable documentation across all 10 sections (`#getting-started` through `#troubleshooting` & `#faq`, including `#install-local`).
6. **Create `privacy.html` and sync store policy copy**: Author the hosted store-ready `./privacy.html` page and update `store/privacy-policy.html` and `store/PRIVACY_POLICY.md` to include **Sonic Horizon** consistently.
7. **Update `manifest.webmanifest`, `sw.js`, and `scripts/build-pwa.js`**: Update manifest branding and add the `./docs.html` shortcut; expand `PRECACHE_ASSETS` and fix per-page navigation caching in `sw.js`; extend `auditPwa()` to validate all precached HTML pages, `styles/site.css`, cross-page transitive module graphs, subpath-safe `./` paths, and all four manifest shortcuts.
8. **Update `.github/workflows/deploy-pages.yml.disabled`**: Add the new site/docs test suites and `deno check` targets (keeping the `.disabled` suffix until Luke explicitly chooses to enable GitHub Pages deployment).
9. **Rebuild `dist/pwa/` via `./build-pwa.sh`**: Verify icon generation, deterministic `CACHE_VERSION`, `.nojekyll`, `release-manifest.json`, and `auditPagesBundle()`.
10. **Write/update Deno test suites and repo documentation**: Add `tests/site-config.test.js`, `tests/site-ui.test.js`, and `tests/docs-search.test.js`; update `tests/accessibility.test.js`, `tests/pwa-package.test.js`, `tests/pwa-service-worker.test.js`, and `tests/github-pages.test.js` (without running tests automatically per Luke's Coding Harness); and update `PUBLISHING.md`, `README.md`, `INSTALL.md`, and `PRODUCT_VISION.md`.

---

## Files & Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `src/site-config.js` | Create | Store listings, platform/avatar metadata, `detectBrowserTarget()`, `resolveStoreAction()` |
| `src/site-ui.js` | Create | Shared PWA header wiring, active nav state, browser-aware install card rendering |
| `src/docs-search.js` | Create | Dependency-injected client-side documentation search/filter controller |
| `styles/site.css` | Create | Shared WCAG 2.2 AA dark-theme stylesheet for landing, docs, and privacy pages |
| `index.html` | Edit | One-stop landing page, install hub, live WebGL2 sandbox, features & compatibility |
| `docs.html` | Create | Full deep-linkable documentation hub with sticky ToC and instant search |
| `privacy.html` | Create | Store-ready standalone HTTPS privacy policy page inside `dist/pwa/` |
| `store/privacy-policy.html` | Edit | Fix naming discrepancy to include **Sonic Horizon** |
| `store/PRIVACY_POLICY.md` | Edit | Fix naming discrepancy to include **Sonic Horizon** |
| `manifest.webmanifest` | Edit | Update branding (`Shader Avatar — Extension & Docs`) and add `./docs.html` shortcut |
| `sw.js` | Edit | Precache multi-page assets and fix per-page navigation cache key handling |
| `scripts/build-pwa.js` | Edit | Audit all precached HTML pages, stylesheets, transitive modules, and `./docs.html` shortcut |
| `.github/workflows/deploy-pages.yml.disabled` | Edit | Add new site/docs test suites and `deno check` modules (keep `.disabled`) |
| `tests/site-config.test.js` | Create | Unit tests for `detectBrowserTarget()`, `resolveStoreAction()`, and config data |
| `tests/site-ui.test.js` | Create | Unit tests for active nav, install card rendering, and PWA shell wiring |
| `tests/docs-search.test.js` | Create | Unit tests for docs search filtering, live announcements, clear, and empty state |
| `tests/accessibility.test.js` | Edit | Audit `styles/site.css` and WCAG landmarks/labels across all 3 HTML pages |
| `tests/pwa-package.test.js` | Edit | Multi-page HTML/CSS/module-graph audit and `./docs.html` shortcut tests |
| `tests/pwa-service-worker.test.js` | Edit | Verify multi-page precaching and non-poisoning per-page navigation caching |
| `tests/github-pages.test.js` | Edit | Assert updated test suites and `deno check` entries in `deploy-pages.yml.disabled` |
| `PUBLISHING.md` | Edit | Reference hosted `./privacy.html` URL and resolved Sonic Horizon naming |
| `README.md` | Edit | Document the landing page, docs site, and privacy hub |
| `INSTALL.md` | Edit | Link `./docs.html` and reflect updated multi-page PWA install copy |
| `PRODUCT_VISION.md` | Edit | Update Tier 1 PWA scope to reflect landing page, demo, docs, and privacy hub |

---

## Edge Cases & Pitfalls Addressed

- **Multi-page SW navigation cache poisoning**: Caching a network fetch of `./docs.html` or `./privacy.html` under `indexUrl` would overwrite the landing page. Normalizing cache keys to each page's own pathname prevents corruption while preserving `./index.html` fallback for unknown routes.
- **Unpublished store listings & unsafe URLs**: Before marketplace approval, store cards must never emit dead `#` links. `resolveStoreAction()` only accepts `https://` URLs when `status === "live"`, falling back cleanly to `./docs.html#install-local` with a `"Coming Soon"` badge.
- **Browser User-Agent overlap**: Edge UAs contain both `"Chrome"` and `"Safari"`; Chrome UAs contain `"Safari"`. Checking `Edg/` before `Chrome`/`Chromium`/`Safari` and excluding Chromium tokens when detecting Safari avoids misrouting visitors, and empty/missing `navigator.userAgent` falls back to `"unknown"`.
- **Existing test contracts & keyboard input isolation**: Preserving a single `<script type="module">` in `index.html`, keeping `#audio-bar` / `#camera-bar` before `#controls-*`, moving reflow/forced-colors assertions to `styles/site.css`, and ignoring single-key shortcuts (`1`–`3`, `F`, `P`) inside `<input>`, `<textarea>`, and `<select>` prevents regressions.
- **Subpath hosting**: Strictly `./`-relative links across all three HTML pages, `styles/site.css`, `manifest.webmanifest`, and `sw.js` ensure `/Shader-Avatar-Manager/docs.html` and `/Shader-Avatar-Manager/privacy.html` work identically on GitHub Pages subpaths, forks, custom domains, and `localhost`.
- **Docs search edge cases**: Empty/whitespace queries show all sections; special regex characters (`[`, `(`, `*`, `?`, `.`) are matched literally without throwing; zero matches surface an explicit empty state with a reset button; clearing restores all sections and ToC links.
- **Privacy naming & file header hygiene**: Consistent **Voice Orb, Singularity, Sonic Horizon & Custom** naming across all policy files, and zero file header comments on new JS files.

---

## Verification

### Automated Checks (Run Manually by Luke)

```bash
./build-pwa.sh
./test.sh --check
```

Or separately:

```bash
deno check src/*.js src/shaders/*.js src/llm/*.js src/extension/*.js scripts/*.js
deno test --allow-read
```

### Local & Subpath Manual Checks

1. Run `./build-pwa.sh --serve --subpath Shader-Avatar-Manager`.
2. Open `http://localhost:8123/Shader-Avatar-Manager/` and verify hero CTA, browser-detected install card highlight, `./docs.html`, and `./privacy.html` links.
3. Test the `#demo` live WebGL2 sandbox (**Sonic Horizon** incl. *Midnight Moon*, **Singularity**, **Voice Orb**, **Mic / Input**, **Device / Tab**, **Camera** + **Privacy Blur**, Fullscreen, Pause, Reduce Motion).
4. Open `./docs.html`, test `#docs-search` (multi-term, no-match reset, clear button, special characters), verify single-key shortcuts don't interfere when typing in inputs, and test deep-link anchors (`#custom-ai`, `#install-local`, `#permissions`, `#troubleshooting`).
5. Wait for **Offline ready**, install the PWA, stop the server, and verify offline navigation across `./index.html`, `./docs.html`, and `./privacy.html` plus **Reload to update** after a change.

### Accessibility & Responsive Checks

1. Reflow at 400% zoom (`320px` CSS viewport width) across all three pages with no horizontal scrolling.
2. Keyboard-only navigation across primary nav, install cards, live demo tabs/controls, docs ToC, search input, and clear button with visible `#fde047` focus outlines.
3. Forced-colors (`@media (forced-colors: active)`) and reduced-motion (`prefers-reduced-motion: reduce`) rendering.

### Optional Go-Live Checklist (Manual, When Ready)

1. Rename `.github/workflows/deploy-pages.yml.disabled` to `.github/workflows/deploy-pages.yml` and update the disabled-file assertion in `tests/github-pages.test.js`.
2. Enable **Settings → Pages → Source: GitHub Actions** on GitHub and deploy to `main`.
3. Flip each store entry in `src/site-config.js` from `status: "coming-soon"` to `status: "live"` with its approved HTTPS listing URL, and paste the live `.../privacy.html` URL into each marketplace submission form.
