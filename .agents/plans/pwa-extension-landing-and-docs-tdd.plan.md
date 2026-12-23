# PWA Production Extension Landing Page & Documentation Site — TDD Implementation Plan

> Specification / architecture plan: [pwa-extension-landing-and-docs.plan.md](./pwa-extension-landing-and-docs.plan.md)

## Goal

Implement [pwa-extension-landing-and-docs.plan.md](./pwa-extension-landing-and-docs.plan.md) using strict **Red -> Green -> Refactor** TDD so the existing offline PWA becomes the production **Shader Avatar** one-stop landing page, interactive WebGL2 demo, documentation hub, and store-ready privacy policy site—with zero external runtime dependencies, subpath-safe GitHub Pages portability, offline multi-page caching, WCAG 2.2 AA accessibility, and zero regressions to existing browser extension targets.

## Scope

### In Scope

- **Site config, browser detection & store action resolver** (`src/site-config.js`): Marketplace listings, version, support URL, supported call platforms, avatar metadata, `detectBrowserTarget()`, and `resolveStoreAction()`.
- **Shared site UI shell** (`src/site-ui.js`): Active nav state, browser-recommended install card rendering, and `createPwaController` wiring.
- **Accessible docs search controller** (`src/docs-search.js`): Multi-term literal search filtering, native `hidden` toggling, clear/reset controls, empty state, and polite live announcements.
- **Multi-page Service Worker hardening** (`sw.js`): Precache all 3 HTML pages, `styles/site.css`, and new JS modules; normalize per-page navigation cache keys so fetching secondary pages never overwrites `./index.html`.
- **Multi-page PWA manifest, audit & staging** (`manifest.webmanifest`, `scripts/build-pwa.js`): Update branding, add `./docs.html` shortcut, audit all precached HTML pages, stylesheets, transitive module graphs, and `./`-relative subpath safety.
- **Landing page, documentation hub, privacy policy & shared stylesheet** (`index.html`, `docs.html`, `privacy.html`, `styles/site.css`): Complete UI, input-safe shortcuts, and WCAG 2.2 AA compliance across all 3 pages.
- **GitHub Pages workflow sync** (`.github/workflows/deploy-pages.yml.disabled`): Add new test suites and `deno check` targets (keeping `.disabled` until explicitly activated).
- **Bundle rebuild, privacy policy naming sync & repo docs sync** (`dist/pwa/`, `store/privacy-policy.html`, `store/PRIVACY_POLICY.md`, `PUBLISHING.md`, `README.md`, `INSTALL.md`, `PRODUCT_VISION.md`).

### Out of Scope

- Implementing Custom AI live LLM generation, persistent settings, or `?clean=1` Clean Feed inside the PWA (deferred; see [pwa-extension-parity.plan.md](./pwa-extension-parity.plan.md)).
- Modifying browser extension runtime or packaging code (`extension/`, `src/extension/`, `scripts/build-extension.js`, `scripts/build-firefox.js`, `scripts/package-cws.js`, `scripts/build-safari.js`, `dist/cws/`, `dist/firefox/`, `safari/`).
- Adding external CSS/JS frameworks, npm dependencies, remote fonts, analytics/telemetry, or a backend server.
- Submitting to extension marketplaces or renaming `.github/workflows/deploy-pages.yml.disabled` automatically.

---

## Requirements Traceability Matrix

| ID | Requirement / Risk | TDD Phase | Source File(s) | Target Test File(s) |
| --- | --- | --- | --- | --- |
| `SITE-1` | Store registry, platform/avatar metadata, browser detection & safe store action resolution | Phase 1 | `src/site-config.js` | `tests/site-config.test.js` |
| `SITE-2` | Shared site UI shell, browser-recommended install card rendering & active nav state | Phase 2 | `src/site-ui.js` | `tests/site-ui.test.js` |
| `SITE-3` | Accessible client-side documentation search/filter controller | Phase 3 | `src/docs-search.js` | `tests/docs-search.test.js` |
| `SITE-4` | Multi-page Service Worker precaching & per-page navigation cache isolation | Phase 4 | `sw.js` | `tests/pwa-service-worker.test.js` |
| `SITE-5` | Multi-page HTML/CSS/module-graph subpath-safe PWA audit & staging | Phase 5 | `scripts/build-pwa.js`, `manifest.webmanifest` | `tests/pwa-package.test.js` |
| `SITE-6` | Landing page, docs, privacy policy, shared stylesheet & WCAG 2.2 AA compliance across all 3 pages | Phase 6 | `index.html`, `docs.html`, `privacy.html`, `styles/site.css` | `tests/accessibility.test.js`, `tests/shader-contract.test.js` |
| `SITE-7` | GitHub Pages workflow test/check sync (keeping `.disabled`) | Phase 6 | `.github/workflows/deploy-pages.yml.disabled` | `tests/github-pages.test.js` |
| `SITE-8` | Bundle rebuild, store privacy policy naming sync & repo docs sync | Phase 7 | `dist/pwa/*`, `store/privacy-policy.html`, `store/PRIVACY_POLICY.md`, `PUBLISHING.md`, `README.md`, `INSTALL.md`, `PRODUCT_VISION.md` | `tests/pwa-package.test.js` |

---

## TDD Workflow & Harness Rules

1. **Red**: Write or update failing deterministic `Deno.test` cases (covering both happy paths and realistic sad/edge paths) in each phase's target test file(s) before changing production code.
2. **Green**: Implement the smallest production change needed to satisfy the tested behavior without refactoring unrelated code.
3. **Refactor**: Keep comments minimal and intent-only; never add file header comments to new files, and remove any existing top-of-file header comment if a modified file has one.
4. **Manual Verification Gate**: Per Luke's Coding Harness, the assistant writes tests and production code without running `deno test` directly; Luke runs the listed checks manually.

---

## Ordered Phased TDD Implementation Steps

### Phase 1: Site Config, Browser Detection & Store Action Resolver (`SITE-1`)
**Target Source**: `src/site-config.js`
**Target Tests**: `tests/site-config.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - `STORE_LISTINGS` defines all 4 marketplaces (`chrome`, `firefox`, `safari`, `edge`) with required metadata (`id`, `name`, `browsers`, `status`, `price`, `url`).
  - `detectBrowserTarget()` maps representative User-Agent strings accurately: Edge (`Edg/`) → `"edge"`, Firefox (`Firefox/`) → `"firefox"`, Safari (`Safari/` without `Chrome`/`Chromium`/`Edg`) → `"safari"`, Chrome / Brave / Arc / Opera / Vivaldi → `"chrome"`.
  - `resolveStoreAction()` returns `{ href: listing.url, external: true, badge: null, label: ... }` when `status === "live"` and `url` uses `https://`.
  - `resolveStoreAction()` returns `{ href: "./docs.html#browsers", external: false, badge: "Coming Soon", label: ... }` when `status === "coming-soon"`.
  - `SITE_VERSION`, `SUPPORT_URL`, `SUPPORTED_PLATFORMS`, and `AVATAR_MODES` include all 4 avatar modes (Voice Orb, Singularity, Sonic Horizon, Custom AI).
- **Sad / edge paths**:
  - `detectBrowserTarget(null)`, `detectBrowserTarget({})`, and unrecognized UA strings return `"unknown"` without throwing.
  - `detectBrowserTarget()` does not misclassify Edge (`Edg/` + `Chrome/` + `Safari/`) or Chrome (`Chrome/` + `Safari/`) as `"safari"`.
  - `resolveStoreAction()` rejects non-HTTPS URLs (`http://`, `javascript:`, empty string, malformed URL) even when `status === "live"`, falling back safely to `./docs.html#browsers` with `"Coming Soon"`.

#### Green — Implementation Changes
- Create `src/site-config.js` exporting `SITE_VERSION`, `SUPPORT_URL`, `STORE_LISTINGS`, `SUPPORTED_PLATFORMS`, `AVATAR_MODES`, `detectBrowserTarget(navigatorObj)`, and `resolveStoreAction(listing)`.

---

### Phase 2: Shared Site UI Shell & Install Cards (`SITE-2`)
**Target Source**: `src/site-ui.js`
**Target Tests**: `tests/site-ui.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - `markActiveNavLink()` sets `aria-current="page"` and active class on the matching navigation link (`index.html`, `docs.html`, `privacy.html`) and clears others.
  - `renderInstallCards()` renders all 4 marketplace cards using `resolveStoreAction()`, marks the detected browser card as recommended (`data-recommended="true"` / badge), and avoids unsafe `innerHTML` injection.
  - `wireSitePwaHeader()` updates `#offline-badge`, `#install-btn`, `#update-btn`, and polite live announcements consistently when `createPwaController` emits state transitions (`offlineReady`, `canInstall`, `updateAvailable`, `isOnline`).
- **Sad / edge paths**:
  - Missing DOM elements (e.g., pages without `#install-cards` or `#hero-install-cta`) are safely ignored without throwing.
  - Unknown browser target renders all 4 cards equally with no broken recommended highlight.
  - Clicking `#install-btn` or `#update-btn` invokes `promptInstall()` / `applyUpdate()` once and handles unavailable outcomes cleanly.

#### Green — Implementation Changes
- Create `src/site-ui.js` exporting dependency-injected `markActiveNavLink()`, `renderInstallCards()`, and `wireSitePwaHeader()` helpers.

---

### Phase 3: Accessible Client-Side Docs Search (`SITE-3`)
**Target Source**: `src/docs-search.js`
**Target Tests**: `tests/docs-search.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - `filterDocSections()` performs case-insensitive multi-term matching across section titles, keywords, and body text (e.g., `"ollama repair"` matches `#custom-ai`).
  - Matching sections and corresponding ToC links stay visible while non-matching ones receive `hidden = true`.
  - `#docs-search-status` announces match counts politely (e.g., `"Showing 2 of 10 sections"`).
  - Clicking the clear / reset button clears `#docs-search`, restores all sections and ToC links, and returns focus to `#docs-search`.
- **Sad / edge paths**:
  - Empty or whitespace-only queries restore all sections and clear the empty state.
  - Regex metacharacters (`(`, `[`, `*`, `?`, `.`, `\`) are matched literally without throwing `SyntaxError`.
  - Zero matches hide all sections and show `#docs-search-empty` with a working reset action.
  - Missing optional DOM nodes degrade safely without throwing.

#### Green — Implementation Changes
- Create `src/docs-search.js` exporting pure `matchesDocQuery(text, query)` and dependency-injected `createDocsSearchController(options)`.

---

### Phase 4: Multi-Page Service Worker Hardening (`SITE-4`)
**Target Source**: `sw.js`
**Target Tests**: `tests/pwa-service-worker.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - `install` precaches `./docs.html`, `./privacy.html`, `./styles/site.css`, `./src/site-config.js`, `./src/site-ui.js`, and `./src/docs-search.js` in addition to the existing app shell assets.
  - Offline `navigate` requests for `./docs.html?q=blur#camera-privacy` and `./privacy.html` return their own cached HTML documents (not `./index.html`).
  - On a cache miss, a successful `200` `basic` non-redirected `navigate` fetch for `./docs.html` stores the response under the normalized `docs.html` URL and leaves cached `./index.html` intact.
- **Sad / edge paths**:
  - Offline `navigate` to an unknown route under scope falls back cleanly to cached `./index.html` (or `503` if `./index.html` is also absent).
  - Redirected `navigate` responses to `./docs.html` or `./privacy.html` are still not cached.
  - Existing trailing-slash scope isolation and cross-origin/POST ignoring continue to pass.

#### Green — Implementation Changes
- Update `PRECACHE_ASSETS` in `sw.js` with the new multi-page assets.
- Update the `navigate` handler in `sw.js` to normalize the cache key to `new URL(url.pathname, scopeUrl).href` on network cache writes while preserving per-request matching (`ignoreSearch: true`) and `./index.html` fallback for uncached offline routes.

---

### Phase 5: Multi-Page Manifest, Audit & Staging (`SITE-5`)
**Target Sources**: `manifest.webmanifest`, `scripts/build-pwa.js`
**Target Tests**: `tests/pwa-package.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - `manifest.webmanifest` declares updated **Shader Avatar** branding and includes shortcuts for `#horizon`, `#singularity`, `#voice`, and `./docs.html`.
  - `auditPwa()` passes on the multi-page workspace, verifying `index.html`, `docs.html`, `privacy.html`, `styles/site.css`, and all transitive ES module imports across every HTML page are precached.
  - `auditPagesBundle()` passes on `dist/pwa/` with `docs.html`, `privacy.html`, `styles/site.css`, `.nojekyll`, and verified SHA-256 entries in `release-manifest.json`.
- **Sad / edge paths**:
  - `auditPwa()` rejects missing `./docs.html` shortcut in `manifest.webmanifest`.
  - `auditPwa()` rejects root-relative stylesheet links (`href="/styles/site.css"`), root-relative `href="/docs.html"` links, or root-relative module imports in `docs.html` or `privacy.html`.
  - `auditPwa()` rejects a stylesheet or JS module imported only by `docs.html` when omitted from `sw.js` `PRECACHE_ASSETS`.
  - `auditPwa()` rejects `docs.html` or `privacy.html` missing required manifest/theme-color/icon metadata.

#### Green — Implementation Changes
- Update `manifest.webmanifest` (`name`, `short_name`, `description`, `./docs.html` shortcut).
- Extend `scripts/build-pwa.js` (`auditPwa()`) to audit all precached HTML pages (`index.html`, `docs.html`, `privacy.html`), linked `./` stylesheets (`styles/site.css`), cross-page transitive ES module imports, and the `./docs.html` manifest shortcut.

---

### Phase 6: Shared Stylesheet, Three-Page Site, Accessibility & Workflow Sync (`SITE-6`, `SITE-7`)
**Target Sources**: `styles/site.css`, `index.html`, `docs.html`, `privacy.html`, `.github/workflows/deploy-pages.yml.disabled`
**Target Tests**: `tests/accessibility.test.js`, `tests/shader-contract.test.js`, `tests/github-pages.test.js`

#### Red — Tests to Write First
- **`tests/accessibility.test.js`**:
  - Read `styles/site.css` (instead of expecting an inline `<style>` block in `index.html`) for fluid `max-width` reflow (no fixed `width: 800px;`), `:focus-visible`, `@media (forced-colors: active)`, and `@media (prefers-reduced-motion: reduce)`.
  - Assert landmarks (`<html lang="en">`, skip link, `<nav aria-label="Primary">`, `<main id="main-content">`, `<h1>`, `<footer>`), PWA header controls (`#offline-badge`, `#install-btn`, `#update-btn`), and labeled form controls across **all three** HTML pages (`index.html`, `docs.html`, `privacy.html`).
  - Assert `docs.html` includes `#docs-search`, `#docs-search-status` (`role="status"`, `aria-live="polite"`), and all 11 end-user documentation section IDs (`#getting-started`, `#browsers`, `#avatars`, `#custom-ai`, `#call-modes`, `#camera-privacy`, `#profiles`, `#permissions`, `#shortcuts`, `#troubleshooting`, `#faq`), with no local/developer install instructions (`install-local`, `Load unpacked`, `about:debugging`, `build-extension.sh`).
  - Assert `index.html` single-key shortcut listener ignores events originating inside `<input>`, `<textarea>`, and `<select>`.
- **`tests/shader-contract.test.js`**:
  - Load `styles/site.css` to check `.canvas-frame:fullscreen` (after extracting inline CSS from `index.html`); confirm all other existing WebGL2 sandbox contracts remain green unchanged.
- **`tests/github-pages.test.js`**:
  - Keep the `.disabled` workflow assertion.
  - Assert `deploy-pages.yml.disabled` invokes `tests/site-config.test.js`, `tests/site-ui.test.js`, and `tests/docs-search.test.js`, and `deno check` includes `src/site-config.js`, `src/site-ui.js`, and `src/docs-search.js`.

#### Green — Implementation Changes
- Create `styles/site.css` migrating and extending the WCAG 2.2 AA dark-theme styles.
- Update `index.html` into the landing page + browser install hub + live WebGL2 sandbox + features/compatibility/privacy overview (keeping single `<script type="module">`, existing shader IDs/uniform bindings, and input-safe shortcuts).
- Create `docs.html` with sticky ToC, instant search, and complete extension documentation.
- Create `privacy.html` naming all four avatar modes (**Voice Orb, Singularity, Sonic Horizon & Custom**) and covering CWS Limited Use, Firefox `data_collection_permissions`, Apple App Privacy, and Support URL.
- Update `.github/workflows/deploy-pages.yml.disabled` with the new test suites and `deno check` targets.

---

### Phase 7: Bundle Rebuild, Privacy Policy Copy Sync & Documentation Sync (`SITE-8`)
- Sync naming in `store/privacy-policy.html` and `store/PRIVACY_POLICY.md` to include **Sonic Horizon** alongside Voice Orb, Singularity, and Custom.
- Rebuild `dist/pwa/` with `./build-pwa.sh` so `sw.js` `CACHE_VERSION`, `dist/pwa/docs.html`, `dist/pwa/privacy.html`, `dist/pwa/styles/site.css`, `.nojekyll`, and `dist/pwa/release-manifest.json` are freshly generated and pass `auditPagesBundle()`.
- Update `PUBLISHING.md`, `README.md`, `INSTALL.md`, and `PRODUCT_VISION.md` to reflect the landing page, docs site, hosted `./privacy.html` URL, and resolved Sonic Horizon naming.

---

## Files & Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `src/site-config.js` | Create | Store listings, metadata, `detectBrowserTarget()`, `resolveStoreAction()` |
| `src/site-ui.js` | Create | Shared shell, active nav state, install card renderer, PWA header wiring |
| `src/docs-search.js` | Create | Client-side documentation search/filter controller |
| `styles/site.css` | Create | Shared WCAG 2.2 AA dark-theme stylesheet |
| `index.html` | Edit | Landing page, install hub, live WebGL2 sandbox, overview sections |
| `docs.html` | Create | Full documentation hub with sticky ToC and instant search |
| `privacy.html` | Create | Store-ready standalone privacy policy page |
| `store/privacy-policy.html` | Edit | Add **Sonic Horizon** for consistent naming |
| `store/PRIVACY_POLICY.md` | Edit | Add **Sonic Horizon** for consistent naming |
| `manifest.webmanifest` | Edit | Updated branding and `./docs.html` shortcut |
| `sw.js` | Edit | Precache new pages/assets and fix per-page navigation cache keys |
| `scripts/build-pwa.js` | Edit | Multi-page HTML/CSS/module-graph subpath audit |
| `.github/workflows/deploy-pages.yml.disabled` | Edit | Add new site/docs tests and `deno check` modules (keep `.disabled`) |
| `tests/site-config.test.js` | Create | Config, browser detection & store action resolver tests |
| `tests/site-ui.test.js` | Create | Shared shell, nav & install card rendering tests |
| `tests/docs-search.test.js` | Create | Docs search filtering, live region, clear & empty-state tests |
| `tests/accessibility.test.js` | Edit | Multi-page WCAG 2.2 AA & `styles/site.css` assertions |
| `tests/pwa-package.test.js` | Edit | Multi-page audit & `./docs.html` shortcut tests |
| `tests/pwa-service-worker.test.js` | Edit | Multi-page precaching & per-page navigation caching tests |
| `tests/github-pages.test.js` | Edit | Assert updated workflow tests & `deno check` targets |
| `PUBLISHING.md` | Edit | Document `./privacy.html` URL and resolved naming |
| `README.md` | Edit | Document landing page, docs site, and privacy hub |
| `INSTALL.md` | Edit | Link `./docs.html` and reflect updated PWA copy |
| `PRODUCT_VISION.md` | Edit | Update Tier 1 PWA scope notes |

---

## Verification

### Automated Checks (Run Manually by Luke)

```bash
./build-pwa.sh
./test.sh --check
```

### Local Subpath & Offline Manual Checks

1. Run `./build-pwa.sh --serve --subpath Shader-Avatar-Manager`.
2. Verify `http://localhost:8123/Shader-Avatar-Manager/`, `./docs.html` (search, clear, empty-state reset, deep links), and `./privacy.html`.
3. Confirm the `#demo` live WebGL2 sandbox works with audio/camera/blur and shortcuts do not fire while typing in `#docs-search` or form controls.
4. Install the PWA once **Offline ready** appears, stop the server, and confirm offline navigation succeeds across all three pages.
5. Verify 400% zoom reflow (`320px` width), keyboard-only focus outlines (`#fde047`), forced colors, and `prefers-reduced-motion`.
