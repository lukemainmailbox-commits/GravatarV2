# Offline PWA Support Plan

## Goal

Update the standalone WebGL2 shader web app (`index.html` and its local `src/` modules) and zero-dependency Deno build pipeline so the project can be installed as a standalone Progressive Web App (PWA) and run 100% offline—without introducing external dependencies or breaking the existing Chrome, Firefox, and Safari browser extension targets.

## Scope

### In Scope

- Adding a W3C Web App Manifest (`manifest.webmanifest`) at the repository root with relative subpath-safe URLs, dark theme/background colors (`#0b0d12`), `display: "standalone"`, app shortcuts for all 3 shaders (`#horizon`, `#singularity`, `#voice`), and `any` + `maskable` PNG icons.
- Generating and committing zero-dependency PWA PNG icons into `icons/` (`icon-32.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-192.png`, `icon-maskable-512.png`, and `apple-touch-icon-180.png`) by reusing `encodePng` and `generateOrbIconPng` from `scripts/build-extension.js` plus a new full-bleed opaque maskable/Apple icon renderer.
- Adding a self-contained classic Service Worker (`sw.js`) at the repository root that precaches the complete offline app shell (`index.html`, `manifest.webmanifest`, all 7 ES modules required by the standalone app, and `icons/*.png`), serves offline navigations (including URL hashes/query strings), cleans up prior `shaders-pwa-*` caches on activation, and supports user-triggered updates via `SKIP_WAITING`.
- Adding a dependency-injected client PWA controller (`src/pwa-register.js`) that registers `./sw.js`, detects installed standalone mode, handles `beforeinstallprompt` / `appinstalled`, surfaces waiting Service Worker updates without mid-session reload disruption, and tracks `online` / `offline` state.
- Updating `index.html` with PWA `<head>` metadata (manifest link, `theme-color`, favicon, Apple touch icon & standalone meta tags, `viewport-fit=cover` safe-area padding), subtle WCAG 2.2 AA–compliant **Install App**, **Update Ready**, and **Offline** indicators in the header, `hashchange` handling for manifest shortcuts, and wiring `src/pwa-register.js` inside the existing `<script type="module">` block.
- Adding `scripts/build-pwa.js` (and a `pwa` target in `build.sh`) to generate `icons/*.png`, stamp a deterministic SHA-256 content revision hash into `sw.js` (`CACHE_VERSION`), audit manifest/HTML/precached-module completeness (`auditPwa`), and stage a clean static hosting bundle in `dist/pwa/` with `dist/pwa/release-manifest.json`.
- Adding Deno unit and audit tests covering happy paths, sad paths, and offline/cache edge cases (`tests/pwa-service-worker.test.js`, `tests/pwa-register.test.js`, `tests/pwa-package.test.js`, plus targeted checks in `tests/accessibility.test.js`).
- Updating `INSTALL.md` and `README.md` with local and HTTPS static-host PWA installation instructions (Chrome/Edge, Safari macOS/iOS, Firefox) and offline usage notes.

### Out of Scope

- Persisting slider/palette control values in `localStorage` or `IndexedDB` across sessions (can be added as a separate follow-up).
- Push notifications, Background Sync, or Periodic Background Sync (the app is fully client-side with no backend server).
- Adding Custom AI LLM shader generation to the standalone PWA (`index.html` keeps its 3 built-in shaders: Sonic Horizon, Singularity, Voice Orb).
- Introducing Node.js, npm, Workbox, Vite, or any third-party build dependency (keep the zero-dependency browser-native ES module + Deno architecture).
- Changing the browser extension manifests, `extension/`, `dist/cws/`, `dist/firefox/`, or `safari/` Xcode project behavior.

---

## Architecture & Key Technical Decisions

### 1. Zero-Build Local & Subpath-Safe Static Architecture

The standalone web app in `index.html` already has zero external network dependencies (system fonts, inline CSS, inline `fs-horizon` GLSL, and 6 local ES modules in `src/`). To preserve zero-build execution with `./run.sh` and support both origin-root hosting (`http://localhost:8123/`, `https://example.com/`) and subpath hosting (e.g., GitHub Pages `https://<user>.github.io/<repo>/`):

- Place `manifest.webmanifest`, `sw.js`, and `icons/` at the repository root and commit the generated `icons/*.png` files (matching how `extension/icons/*.png` is committed).
- Use strictly relative `./` URLs in `manifest.webmanifest` (`id`, `start_url`, `scope`, `icons`, `shortcuts`), `index.html`, and `sw.js` (`PRECACHE_ASSETS`), resolving against `self.registration.scope` inside the Service Worker.
- Stage a stripped static deploy bundle into `dist/pwa/` (already ignored by `.gitignore`) containing only `index.html`, `manifest.webmanifest`, `sw.js`, `icons/`, and the exact `src/` modules used by the web app—excluding `extension/`, `tests/`, `scripts/`, `safari/`, and markdown docs.

### 2. Web App Manifest (`manifest.webmanifest`)

Use the `.webmanifest` extension (already mapped to `application/manifest+json` by `python3 -m http.server` and standard static hosts, and clearly distinct from `extension/manifest.json`):

- `id`: `"./"`
- `name`: `"WebGL2 GLSL Shaders"`
- `short_name`: `"GLSL Shaders"`
- `description`: `"Offline-ready audio-reactive WebGL2 GLSL shader visualizers with optional privacy-blurred live camera compositing."`
- `start_url`: `"./index.html"`
- `scope`: `"./"`
- `display`: `"standalone"`
- `background_color`: `"#0b0d12"`
- `theme_color`: `"#0b0d12"`
- `categories`: `["entertainment", "graphics", "music", "utilities"]`
- `icons`:
  - `./icons/icon-192.png` (`192x192`, `image/png`, `purpose: "any"`)
  - `./icons/icon-512.png` (`512x512`, `image/png`, `purpose: "any"`)
  - `./icons/icon-maskable-192.png` (`192x192`, `image/png`, `purpose: "maskable"`)
  - `./icons/icon-maskable-512.png` (`512x512`, `image/png`, `purpose: "maskable"`)
- `shortcuts`:
  - **Sonic Horizon** → `./index.html#horizon`
  - **Singularity** → `./index.html#singularity`
  - **Voice Orb** → `./index.html#voice`

### 3. Icon Pipeline (`scripts/build-pwa.js`)

Reuse `encodePng` and `generateOrbIconPng` from `scripts/build-extension.js` and add an opaque full-bleed renderer (`generateSolidOrbIconPng(size, options)`):

- `icons/icon-32.png`, `icons/icon-192.png`, `icons/icon-512.png`: rounded-square transparent PNGs (`purpose: "any"` + favicon).
- `icons/icon-maskable-192.png`, `icons/icon-maskable-512.png`: 100% opaque `#0b0d12` full-bleed PNGs with the orb artwork scaled inside the W3C 80% safe-zone circle (`radius <= 0.40 * size`) so Android, macOS, and Windows adaptive masks never clip the glowing ring.
- `icons/apple-touch-icon-180.png`: `180x180` 100% opaque `#0b0d12` PNG so iOS/iPadOS/Safari Home Screen and Dock icons render without black transparent-corner artifacts.

### 4. Classic Self-Contained Service Worker (`sw.js`)

Use a classic (non-module) `sw.js` for maximum browser compatibility and reliable byte-diff update detection when `CACHE_VERSION` changes:

- **Precache manifest (`PRECACHE_ASSETS`)**:
  - `./`, `./index.html`, `./manifest.webmanifest`
  - `./src/audio-analysis.js`, `./src/audio-capture.js`, `./src/audio-gpu.js`
  - `./src/camera-capture.js`, `./src/camera-gpu.js`, `./src/shaders/avatar-shaders.js`, `./src/pwa-register.js`
  - `./icons/icon-32.png`, `./icons/icon-192.png`, `./icons/icon-512.png`, `./icons/icon-maskable-192.png`, `./icons/icon-maskable-512.png`, `./icons/apple-touch-icon-180.png`
- **Cache versioning**: `const CACHE_PREFIX = "shaders-pwa-"; const CACHE_VERSION = "<short-sha256>"; const CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;`. `scripts/build-pwa.js` computes a deterministic 12-char SHA-256 digest over all precached assets and updates `CACHE_VERSION` automatically so edits never leave installed users on stale caches.
- **`install`**:
  - Opens `CACHE_NAME` and precaches every entry using `new Request(resolvedUrl, { cache: "reload" })` so stale HTTP browser caches cannot poison a new SW version.
  - On first install (`!self.registration.active`), calls `self.skipWaiting()` so the app becomes offline-ready immediately without requiring a second load.
  - On subsequent updates, stays in the `waiting` state until the user triggers an update (or closes and reopens all app windows).
- **`activate`**:
  - Deletes only caches starting with `shaders-pwa-` whose key !== `CACHE_NAME` (preserving any unrelated caches on shared origins such as `localhost`).
  - Calls `self.clients.claim()`.
- **`message`**:
  - Handles `{ type: "SKIP_WAITING" }` by calling `self.skipWaiting()`.
- **`fetch`**:
  - Ignores non-`GET` requests, non-`http:`/`https:` schemes (`chrome-extension:`, `blob:`, `data:`), cross-origin requests, and URLs outside `self.registration.scope`.
  - **Cache-first** for same-origin assets inside scope (instant 0ms offline startup, immune to flaky/captive-portal networks): checks `caches.match(request)`, falls back to network, and caches valid `response.ok && response.type === "basic"` responses into `CACHE_NAME`.
  - **Navigations (`request.mode === "navigate"`)**: matches cached `./index.html` (with `{ ignoreSearch: true }` fallback so `/?source=pwa` or `/#voice` always resolves offline), falling back to `fetch(request)` only if uncached.

### 5. Dependency-Injected Client Controller (`src/pwa-register.js`)

Follow the codebase's factory/DI pattern (matching `src/audio-capture.js` and `src/camera-capture.js`, with no file header comments):

- Export `createPwaController(options = {})` accepting `{ windowObj, navigatorObj, swUrl = "./sw.js", scope = "./", onStateChange, reloadFn }`.
- Expose `{ init, promptInstall, applyUpdate, getState, destroy }`.
- State snapshot: `{ supported, registered, offlineReady, updateAvailable, canInstall, isStandalone, isOnline }`.
- Safeguards:
  - Gracefully no-ops when `navigator.serviceWorker` is unavailable (insecure non-localhost HTTP or unsupported browser) or when `register()` rejects (private browsing / restricted storage).
  - Captures `beforeinstallprompt` (`preventDefault()`), consumes the deferred event once on `promptInstall()`, and returns `{ outcome: "accepted" | "dismissed" | "unavailable" }`.
  - Guards `applyUpdate()` + `controllerchange` with a single-reload latch so double-clicking **Update Ready** cannot trigger a reload loop.
  - Tracks `navigator.onLine` and `online`/`offline` events.

### 6. `index.html` Integration & Existing Test Contract Safeguards

- **Single `<script type="module">` rule**: Both `tests/accessibility.test.js` and `tests/shader-contract.test.js` extract the primary script via `source.match(/<script\s+type="module">([\s\S]*?)<\/script>/)`. Import `createPwaController` inside the **existing** `<script type="module">` block—never prepend a second `<script type="module">`.
- **WCAG 2.2 AA compliance**:
  - Keep fluid `width: 100%; max-width: 800px;` layout (no fixed `width: 800px;` rule).
  - Use visible labels matching accessible names on new header controls (`#install-btn` `"Install App"`, `#update-btn` `"Update Ready"`) and native `hidden` attribute when inactive.
  - Style `#offline-badge` (`role="status"`, `aria-live="polite"`) with > 7:1 contrast and `@media (forced-colors: active)` support.
  - Announce `"App ready for offline use"`, `"App update available"`, and `"App installed"` via existing `announce(...)` (`#sr-announce`).
- **Safe-area & shortcut support**:
  - Update viewport meta to `width=device-width, initial-scale=1.0, viewport-fit=cover` and apply `env(safe-area-inset-*)` padding on `body`.
  - Add a `hashchange` listener so `#horizon`, `#singularity`, and `#voice` manifest shortcuts switch shaders even when the PWA window is already open.

---

## Ordered Implementation Steps

1. **Create `src/pwa-register.js`**
   - Implement `createPwaController(options)` with Service Worker registration, `waiting` / `updatefound` detection, `applyUpdate()` (`SKIP_WAITING` + guarded `controllerchange` reload), `beforeinstallprompt` / `appinstalled` handling, `display-mode: standalone` detection, `online` / `offline` tracking, and `destroy()` cleanup.
2. **Create `manifest.webmanifest`**
   - Add the W3C Web App Manifest at repository root with relative `./` URLs, `any` + `maskable` icon entries, theme/background colors (`#0b0d12`), and the 3 shader shortcuts.
3. **Create `sw.js`**
   - Implement the classic Service Worker with `CACHE_PREFIX`, `CACHE_VERSION`, `PRECACHE_ASSETS`, `install` (cache-busted precache + first-install `skipWaiting()`), `activate` (scoped old-cache pruning + `clients.claim()`), `message` (`SKIP_WAITING`), and `fetch` (same-origin scope guard, cache-first app shell, offline navigation fallback with `ignoreSearch: true`).
4. **Create `scripts/build-pwa.js` and wire into `build.sh`**
   - Export `generateSolidOrbIconPng`, `collectHtmlModuleGraph`, `computePwaContentHash`, `auditPwa`, and `buildPwa`.
   - Generate `icons/*.png` (`32`, `192`, `512`, `maskable-192`, `maskable-512`, `apple-touch-icon-180`).
   - Walk `index.html`'s `<script type="module">` imports and transitive relative `src/` imports to verify 100% coverage in `sw.js`'s `PRECACHE_ASSETS`.
   - Stamp the deterministic SHA-256 `CACHE_VERSION` into `sw.js`, run `auditPwa()`, and stage the static bundle + SHA-256 checksums into `dist/pwa/` and `dist/pwa/release-manifest.json`.
   - Add the `pwa` target to `build.sh` (both standalone `./build.sh pwa` and included in `./build.sh all`).
5. **Update `index.html`**
   - Add `<head>` PWA links and meta tags (`manifest.webmanifest`, `theme-color`, `description`, favicon, `apple-touch-icon`, `apple-mobile-web-app-*`, `mobile-web-app-capable`, `viewport-fit=cover`).
   - Add safe-area padding and `.offline-badge` styles (including `@media (forced-colors: active)`).
   - Add hidden `#install-btn`, `#update-btn`, and `#offline-badge` elements inside `<header> .meta`.
   - Import and initialize `createPwaController` inside the existing `<script type="module">` block, wire button click handlers and `#sr-announce` announcements, and add a `hashchange` listener for `#horizon` / `#singularity` / `#voice`.
6. **Run the PWA build script to generate icons and verify staging**
   - Run `deno run --allow-read --allow-write scripts/build-pwa.js` to populate `icons/*.png`, stamp `sw.js` `CACHE_VERSION`, pass `auditPwa()`, and stage `dist/pwa/`.
7. **Write Deno unit and packaging tests (happy & sad paths)**
   - Create `tests/pwa-service-worker.test.js`, `tests/pwa-register.test.js`, and `tests/pwa-package.test.js`.
   - Update `tests/accessibility.test.js` with assertions for the new PWA header controls and live announcements (without breaking existing assertions).
8. **Update documentation**
   - Update `INSTALL.md` with a dedicated **Install as an Offline PWA** section covering local install (`./run.sh` → `http://localhost:8123/`), HTTPS static deployment (`dist/pwa/` on GitHub Pages / Cloudflare Pages / Netlify), Chrome/Edge install, Safari macOS (**Add to Dock**) & iOS (**Add to Home Screen**), offline verification, and hardware permissions while offline.
   - Update `README.md` project overview, project structure tree, and build commands (`./build.sh pwa` / `scripts/build-pwa.js`).

---

## Files / Areas Likely to Be Touched

- **New files**:
  - `manifest.webmanifest`
  - `sw.js`
  - `src/pwa-register.js`
  - `scripts/build-pwa.js`
  - `icons/icon-32.png`
  - `icons/icon-192.png`
  - `icons/icon-512.png`
  - `icons/icon-maskable-192.png`
  - `icons/icon-maskable-512.png`
  - `icons/apple-touch-icon-180.png`
  - `tests/pwa-service-worker.test.js`
  - `tests/pwa-register.test.js`
  - `tests/pwa-package.test.js`
  - Generated (gitignored) artifacts: `dist/pwa/*`, `dist/pwa/release-manifest.json`
- **Modified files**:
  - `index.html`
  - `build.sh`
  - `tests/accessibility.test.js`
  - `INSTALL.md`
  - `README.md`

---

## Edge Cases & Pitfalls to Watch

- **Single `<script type="module">` regex in existing tests**: Adding a second `<script type="module">` before the main app script would break `tests/accessibility.test.js` and `tests/shader-contract.test.js`. Keep all PWA client wiring inside the existing module script.
- **No file header comments**: Per Luke's Coding Harness, omit file header comments (`@fileoverview`, etc.) on all newly created files.
- **Precache drift**: If a future edit adds a new `src/*.js` import to `index.html` (or transitively from an imported module) without updating `sw.js`, the PWA will break offline. `auditPwa()` in `scripts/build-pwa.js` and `tests/pwa-package.test.js` must dynamically parse the module import graph from `index.html` and fail if any imported local file is missing from `PRECACHE_ASSETS`.
- **Stale cache poisoning & shared-origin safety**: Precaching must use `{ cache: "reload" }`, and cache cleanup on `activate` must only delete keys prefixed with `shaders-pwa-` so other apps served on `localhost` are untouched.
- **Non-localhost HTTP origins**: Browsers restrict both Service Workers and `getUserMedia` on plain `http://` LAN IPs. `createPwaController` must fail silently without impacting shader rendering.
- **Safari / Firefox install UX**: `beforeinstallprompt` is Chromium-only. Keep `#install-btn` hidden when the event does not fire, and rely on `apple-touch-icon-180.png` + `apple-mobile-web-app-*` meta tags for Safari iOS/macOS.
- **Audio & Camera offline**: `getUserMedia` (mic/webcam) and `getDisplayMedia` (tab/system audio) operate completely locally in an installed offline PWA; existing error handling in `src/audio-capture.js` and `src/camera-capture.js` continues to apply.

---

## Verification

### Automated Unit & Audit Tests (for Luke to run manually with `deno test --allow-read`)

- **`tests/pwa-service-worker.test.js`** *(runs `sw.js` in a mock `ServiceWorkerGlobalScope` harness, matching `tests/content-script.test.js`)*:
  - Happy paths: `install` precaches all `PRECACHE_ASSETS` with `{ cache: "reload" }` and calls `skipWaiting()` on first install; `activate` deletes stale `shaders-pwa-*` caches while preserving unrelated cache names and calls `clients.claim()`; `fetch` serves cached app-shell assets offline, resolves offline navigations (`/#voice`, `/?source=pwa`) to cached `./index.html`, and caches valid same-origin `200` basic responses; `message` with `{ type: "SKIP_WAITING" }` triggers `skipWaiting()`.
  - Sad paths: ignores `POST` requests, cross-origin requests, out-of-scope paths, `chrome-extension:`/`blob:`/`data:` URLs; does not cache `404`/`500` or opaque responses; does not call `skipWaiting()` on update when an active worker already exists; handles unknown `message` payloads safely.
- **`tests/pwa-register.test.js`**:
  - Happy paths: registers `./sw.js` with `{ scope: "./" }`; detects initial `offlineReady`; detects waiting/newly-installed update (`updateAvailable: true`); `applyUpdate()` posts `SKIP_WAITING` and reloads once on `controllerchange`; captures `beforeinstallprompt`, invokes `prompt()`, clears single-use event, and handles `appinstalled`; detects `display-mode: standalone`; updates `isOnline` on `online`/`offline` events; `destroy()` removes listeners.
  - Sad paths: graceful no-op when `navigator.serviceWorker` is missing; catches rejected `register()` without throwing; `promptInstall()` returns `{ outcome: "unavailable" }` when called before `beforeinstallprompt` or on double-click; `applyUpdate()` is a safe no-op when no waiting worker exists and ignores duplicate `controllerchange` events.
- **`tests/pwa-package.test.js`**:
  - Happy paths: `manifest.webmanifest` validates with required fields, relative URLs, 192 & 512 `any` + `maskable` PNG icons, and 3 shader shortcuts; generated PNGs in `icons/` have valid PNG signatures and exact IHDR dimensions (`32`, `180`, `192`, `512`); `auditPwa()` passes; every local ES module imported directly or transitively by `index.html` is listed in `sw.js` `PRECACHE_ASSETS`; `dist/pwa/release-manifest.json` matches SHA-256 checksums of staged files.
  - Sad paths: `auditPwa()` rejects missing manifest fields, missing icon files, absolute `/` paths that break subpath hosting, and missing transitive imports from `PRECACHE_ASSETS`.
- **`tests/accessibility.test.js`**:
  - Existing WCAG 2.2 AA checks continue to pass, plus verification that `#install-btn`, `#update-btn`, and `#offline-badge` have accessible names/roles and `hidden` defaults.

### Build Check

```bash
deno run --allow-read --allow-write scripts/build-pwa.js
./build.sh pwa
```

### Manual Browser & Offline Checks

1. Start the local server with `./run.sh` and open `http://localhost:8123/` in Chrome or Edge.
2. Open **DevTools → Application → Manifest** and verify zero errors/warnings, all 4 manifest icons (including maskable safe-zone preview), and the 3 shader shortcuts.
3. Open **DevTools → Application → Service Workers** and **Cache Storage** to confirm `sw.js` is activated and `shaders-pwa-<hash>` contains `index.html`, `manifest.webmanifest`, all 7 `src/` modules, and all 6 `icons/*.png`.
4. Click **Install App** (or browser omnibox install icon) to install the standalone PWA window; verify the window opens with `#0b0d12` dark chrome and no browser toolbar.
5. Stop `./run.sh` (or enable **DevTools → Network → Offline**), relaunch the installed PWA (and test reloading `/`, `/#horizon`, `/#singularity`, `/#voice`), and verify:
   - All 3 WebGL2 shaders render smoothly offline with zero network errors.
   - The subtle **Offline** badge appears when network connectivity is absent.
   - Local **Mic / Input** and **Camera** (including **Blur Camera**) still function offline.
6. Test the update flow: make a small edit, run `./build.sh pwa`, restart `./run.sh`, reopen the PWA, verify **Update Ready** appears without interrupting the active canvas, click **Update Ready**, and confirm the new version loads cleanly and prunes the old `shaders-pwa-*` cache.
7. *(macOS / iOS Safari)* Open over `http://localhost:8123/` or HTTPS, test **File → Add to Dock…** (macOS) or **Share → Add to Home Screen** (iOS), verify `apple-touch-icon-180.png` renders cleanly, and confirm offline relaunch works.
