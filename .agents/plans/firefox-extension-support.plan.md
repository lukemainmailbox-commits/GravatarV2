# Firefox Extension Support Plan

## Goal

Update the Shader Avatar extension runtime, zero-dependency Deno build pipeline, tests, and documentation so the project builds and installs cleanly as a Manifest V3 Firefox extension—both locally via `about:debugging` and as an AMO-ready `.xpi` package—without breaking the existing Chrome Web Store (`extension/` → `dist/cws/`) or Safari (`dist/safari/`) targets.

## Scope

### In Scope

- Adding `scripts/build-firefox.js` to transform `extension/manifest.json` into a Firefox MV3 manifest (`dist/firefox/web-extension/manifest.json`), run an automated Firefox/AMO policy audit (`auditExtensionForFirefox`), package a deterministic `.xpi` archive (`dist/firefox/shader-avatar-firefox-v<version>.xpi`, reusing `buildZipArchive` from `scripts/package-cws.js`), and write SHA-256 checksums to `dist/firefox/release-manifest.json`.
- Fixing Firefox MV3 runtime and AMO-linter incompatibilities in shared extension code:
  - `extension/options.js`: call `requestLlmHostPermission()` synchronously inside the `llmSaveBtn` and `llmTestBtn` click handlers *before* any `await` (`saveLlmConfig` / `hasLlmHostPermission`), because Firefox rejects `browser.permissions.request()` with `Error: permissions.request may only be called from a user input handler` once an async boundary is crossed.
  - `src/extension/popup-controller.js`: replace `window.confirm()` on `#reset-defaults-btn` inside action popups with an accessible inline two-step confirmation (first click arms `"Confirm Reset?"` with a 5-second timeout; second click resets; preserve `deps.confirmFn` override when injected), because native modal dialogs steal focus and immediately close Firefox extension popups.
  - `src/extension/popup-controller.js`: replace `selectEl.innerHTML = ""` in `populateDeviceSelect()` with `replaceChildren()` / `textContent = ""` fallback (keeping mock DOM compatibility in `tests/popup-controller.test.js`) to eliminate AMO `addons-linter` `innerHTML` warnings.
  - `src/avatar-engine.js`: harden `captureStream()` so if `captureStream(0)` returns a video track lacking `typeof track.requestFrame === "function"`, it stops that track and falls back to `canvas.captureStream(fps)`.
  - `extension/background.js`: add `.catch()` error handling around async `runtime.onMessage` handlers so unexpected rejections always call `sendResponse({ ok: false, ... })` instead of hanging Firefox's promise-based `browser.runtime.sendMessage`.
  - `extension/options.html` & `extension/options.js`: add a synchronous **Grant Call Site Access** button (requesting `https://*/*`, `http://localhost/*`, `http://127.0.0.1/*` via `permissions.request` for Firefox MV3's opt-in host-permission UX) and update Chrome-specific UI copy (`chrome.storage.*`) to browser-neutral wording (`browser storage` / `storage.local` / `storage.sync`).
- Writing Deno unit & packaging tests (`tests/firefox-extension.test.js` plus targeted regression tests in existing suites).
- Documenting Firefox architecture, local test install (`about:debugging`), and AMO / signed `.xpi` production install in `FIREFOX_EXTENSION.md`, `INSTALL.md`, and `README.md`.

### Out of Scope

- Firefox for Android (`gecko_android`) mobile layout or mobile WebRTC support.
- Publishing/signing on addons.mozilla.org (AMO) or introducing Node.js/npm/`web-ext` as required build dependencies (keep the zero-dependency Deno build; document optional `web-ext lint` / `web-ext sign` for maintainers).
- Changing the standalone 5-shader showcase (`index.html`), the Chrome Web Store manifest (`extension/manifest.json`), or the Safari Xcode project (`safari/`).
- Supporting Firefox versions older than `140.0` (no `web_accessible_resources` script-tag fallback needed for Firefox because `world: "MAIN"` landed in Firefox 128 and `data_collection_permissions` requires Firefox 140+).

---

## Architecture & Key Technical Decisions

### 1. Separate Firefox Build Output (`dist/firefox/`)

Mirrors `scripts/build-safari.js` so `extension/manifest.json` stays CWS-compliant. Chrome rejects `background.scripts`, whereas Firefox MV3 runs non-persistent event pages via `background.scripts` instead of `service_worker`.

### 2. Firefox Manifest Transformations (`createFirefoxManifest`)

- **Strip Chrome-only keys**: remove `minimum_chrome_version` and `version_name`.
- **Convert `background`**: set `{ "scripts": ["background.js"], "type": "module" }` and remove `service_worker`.
- **Add `browser_specific_settings.gecko`**:
  - `id`: `"shader-avatar@shaderavatar.app"` (explicit add-on ID required by Firefox for `browser.storage.sync` and AMO MV3 packages; configurable/finalizable before first AMO publish).
  - `strict_min_version`: `"140.0"` (aligns with Firefox 140 / ESR 140; guarantees native `world: "MAIN"`, `optional_host_permissions`, `storage.session`, ES-module event pages, and built-in `data_collection_permissions` consent).
  - `data_collection_permissions`: `{ "required": ["none"] }` (mandatory for AMO submissions since Nov 2025 / 2026).
- **Retain `content_scripts`**: keep `world: "MAIN"` (`page-bridge.js`) and `world: "ISOLATED"` (`content-script.js`) at `run_at: "document_start"` with `all_frames: true`. Do **not** add `page-bridge.js` to `web_accessible_resources` (prevents extension fingerprinting).
- **Retain permissions**: keep `permissions: ["storage"]` and `optional_host_permissions: ["https://*/*", "http://localhost/*", "http://127.0.0.1/*"]`.

### 3. Runtime Compatibility Fixes

1. **Synchronous user-gesture permission requests (`extension/options.js`, `src/extension/webext-api.js`)**: Trigger `requestLlmHostPermission()` directly inside click handlers before any `await`, avoiding `permissions.request may only be called from a user input handler`. Skip redundant pre-check `permissions.contains()` before `permissions.request()` because `permissions.request()` resolves to `true` immediately when already granted.
2. **Inline two-step reset confirmation (`src/extension/popup-controller.js`)**: Avoid `window.confirm()` inside action popups because native modal dialogs steal focus and dismiss Firefox popups immediately. First click changes button text to `"Confirm Reset?"` with a 5-second auto-revert timer (and polite live announcement); second click resets. Keep `deps.confirmFn` override support when injected in tests or standalone contexts.
3. **AMO-clean DOM clearing (`src/extension/popup-controller.js`)**: Replace `selectEl.innerHTML = ""` in `populateDeviceSelect()` with `replaceChildren()` (falling back to `textContent = ""` when unavailable) while preserving compatibility with minimal mock elements in `tests/popup-controller.test.js`.
4. **Canvas `captureStream(0)` track guard (`src/avatar-engine.js`)**: After calling `canvas.captureStream(0)` when `CanvasCaptureMediaStreamTrack.prototype.requestFrame` appears defined, check whether the returned video track actually exposes `typeof track.requestFrame === "function"`. If not, stop that track and fall back to `canvas.captureStream(fps)`.
5. **Async message rejection safety (`extension/background.js`)**: Chain `.catch()` onto the promises inside `runtime.onMessage` handlers (`GENERATE_CUSTOM_SHADER`, `REPAIR_CUSTOM_SHADER`, `CANCEL_CUSTOM_SHADER`, `TEST_LLM_CONNECTION`) so unexpected rejections always call `sendResponse({ ok: false, ... })` instead of leaving Firefox's promise-based `browser.runtime.sendMessage` hanging.
6. **Firefox MV3 host-permission onboarding (`extension/options.html`, `extension/options.js`)**: Add a synchronous **Grant Call Site Access** button that requests `https://*/*`, `http://localhost/*`, and `http://127.0.0.1/*` via `permissions.request()` (helpful when Firefox MV3 leaves site access disabled on install or in `about:debugging`). Update Chrome-specific `chrome.storage.*` UI copy to browser-neutral wording (`browser storage` / `storage.local` / `storage.sync`).

---

## Ordered Implementation Steps

1. **Fix Firefox runtime & AMO-linter issues in shared modules**
   - Update `src/extension/popup-controller.js`: replace `window.confirm()` in action popups with the inline two-step `"Confirm Reset?"` flow (5-second timeout, keeping `deps.confirmFn` override) and replace `selectEl.innerHTML = ""` in `populateDeviceSelect()` with `replaceChildren()` / `textContent = ""`.
   - Update `src/avatar-engine.js`: add the `requestFrame` capability fallback in `captureStream()`.
   - Update `extension/background.js`: add `.catch()` handlers around async `runtime.onMessage` branches so `sendResponse` is always called.
   - Update `extension/options.js` (and helper in `src/extension/webext-api.js` if needed): call `requestLlmHostPermission()` synchronously inside `llmSaveBtn` and `llmTestBtn` click handlers before any `await`.
2. **Add Firefox MV3 site-access grant button and neutral storage copy**
   - Update `extension/options.html` and `extension/options.js` with a synchronous **Grant Call Site Access** button (`https://*/*`, `http://localhost/*`, `http://127.0.0.1/*`) and browser-neutral storage copy (`browser storage` / `storage.local` / `storage.sync`).
3. **Create `scripts/build-firefox.js`**
   - Export `createFirefoxManifest`, `auditExtensionForFirefox`, and `buildFirefoxExtension`.
   - Rebuild `extension/` via `buildExtension()`, copy production files to `dist/firefox/web-extension/`, write Firefox-tailored `manifest.json`, audit against Firefox MV3/AMO rules, package deterministic `dist/firefox/shader-avatar-firefox-v<version>.xpi` (reusing `buildZipArchive` from `scripts/package-cws.js`), and write SHA-256 checksums to `dist/firefox/release-manifest.json`.
4. **Rebuild all extension targets**
   - Run `scripts/build-extension.js`, `scripts/package-cws.js`, `scripts/build-safari.js --no-xcode`, and `scripts/build-firefox.js` so `extension/lib/`, `extension/page-bridge.js`, and all `dist/*` outputs stay in sync.
5. **Add and update Deno tests (happy & sad paths)**
   - Create `tests/firefox-extension.test.js` and add targeted regression tests to `tests/popup-controller.test.js`, `tests/avatar-engine.test.js`, and `tests/webext-api.test.js`.
6. **Update documentation**
   - Create `FIREFOX_EXTENSION.md` covering architecture, Gecko manifest differences, compatibility fixes, `about:debugging` testing, optional `web-ext` linting/signing, and AMO submission guidance.
   - Update `INSTALL.md` and `README.md` with Firefox local test install and `.xpi`/AMO production install instructions (and optionally add AMO notes in `store/STORE_LISTING.md` while keeping all existing `tests/cws-package.test.js` assertions intact).

---

## Files / Areas Likely to Be Touched

- **New files**:
  - `scripts/build-firefox.js`
  - `tests/firefox-extension.test.js`
  - `FIREFOX_EXTENSION.md`
  - Generated artifacts: `dist/firefox/web-extension/*`, `dist/firefox/shader-avatar-firefox-v1.0.0.xpi`, `dist/firefox/release-manifest.json`
- **Modified files**:
  - `extension/options.js`, `extension/options.html`
  - `extension/background.js`
  - `src/extension/popup-controller.js`
  - `src/extension/webext-api.js`
  - `src/avatar-engine.js`
  - Regenerated artifacts: `extension/lib/*`, `extension/page-bridge.js`, `dist/cws/*`, `dist/safari/*`
  - `INSTALL.md`, `README.md` (and optionally `store/STORE_LISTING.md`)
  - Existing tests: `tests/popup-controller.test.js`, `tests/avatar-engine.test.js`, `tests/webext-api.test.js`

---

## Verification

### Automated Unit Tests (for Luke to run manually with `deno test --allow-read` and `deno check`)

- **`tests/firefox-extension.test.js`**:
  - Happy path: `createFirefoxManifest` strips `minimum_chrome_version` / `version_name`, sets `background: { scripts: ["background.js"], type: "module" }` with no `service_worker`, adds `browser_specific_settings.gecko` (`id`, `strict_min_version: "140.0"`, `data_collection_permissions: { required: ["none"] }`), retains `world: "MAIN"` / `world: "ISOLATED"` content scripts and omits `web_accessible_resources`.
  - Sad path: `auditExtensionForFirefox` rejects missing/malformed `gecko.id`, missing `data_collection_permissions`, `background.service_worker`, missing referenced files, and forbidden JS/HTML patterns (`eval()`, `new Function()`, `document.write()`, `innerHTML`).
  - Package integrity: `dist/firefox/shader-avatar-firefox-v1.0.0.xpi` exists, places `manifest.json` at ZIP root, excludes hidden/test/`extension/` paths, and matches `dist/firefox/release-manifest.json` SHA-256 checksums; packaged JS contains no `innerHTML` assignments.
- **`tests/popup-controller.test.js`**:
  - Two-step inline **Reset Defaults** confirmation (first click arms `"Confirm Reset?"` without resetting or calling `window.confirm()`, second click resets, timeout reverts cleanly after 5s, injected `deps.confirmFn` override still works).
  - `populateDeviceSelect` updates options cleanly without touching `innerHTML`.
- **`tests/avatar-engine.test.js`**:
  - `captureStream(0)` fallback stops the un-requestable track and retries `canvas.captureStream(fps)` when `track.requestFrame` is missing.
- **`tests/webext-api.test.js`**:
  - Synchronous `permissions.request` invocation before any microtask/`await` in click handlers / permission helpers, plus host-permission site-access helper happy/sad paths (granted, denied, invalid origin).

### Build & Lint Checks

```bash
deno run --allow-read --allow-write scripts/build-extension.js
deno run --allow-read --allow-write scripts/build-firefox.js
deno run --allow-read --allow-write scripts/package-cws.js
deno run --allow-read --allow-write --allow-run scripts/build-safari.js --no-xcode
# Optional maintainer lint check (Node.js/npm not required for build):
npx --yes web-ext lint -s dist/firefox/web-extension
```

### Manual Firefox Checks

1. Load `dist/firefox/web-extension/manifest.json` via `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** and verify zero manifest warnings or errors.
2. Verify host access permissions under `about:addons` → **Shader Avatar** → **Permissions** (or click **Setup & Privacy → Grant Call Site Access**).
3. Test popup WebGL2 preview, **Test Mic**, **Test Camera**, two-step **Reset Defaults** (confirming the popup stays open), and `storage.sync` persistence across reload.
4. Test `options.html` **Save & Grant Host Access** and **Test Connection** to verify Firefox's optional permission prompt succeeds with no user-input-handler error.
5. Test Custom AI generation/repair while closing and reopening the popup mid-request.
6. Test a live WebRTC call (`https://webrtc.github.io/samples/src/content/getusermedia/gum/`, Jitsi, or Google Meet) in both **Replace Default Camera** and **Virtual Device Only** modes, switching shaders mid-call, toggling **Avatar On/Off**, and verifying background tab keep-alive.

---

## Open Decisions to Confirm Before Publishing

1. **Permanent Gecko Add-on ID**: Confirm the final `browser_specific_settings.gecko.id` (placeholder: `shader-avatar@shaderavatar.app`) before the first AMO upload—AMO permanently locks an extension's ID after initial submission.
2. **AMO Distribution Channel & Data Declaration**: Confirm whether to publish **Listed** on addons.mozilla.org or **Unlisted / Self-distributed** signed `.xpi`, and verify that `data_collection_permissions: { required: ["none"] }` matches AMO's review stance on optional user-configured BYOK LLM prompts.
