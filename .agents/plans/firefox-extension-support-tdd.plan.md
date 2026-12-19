# Firefox Extension Support — TDD Implementation Plan

> Specification / architecture plan: [firefox-extension-support.plan.md](./firefox-extension-support.plan.md)

## Goal

Implement [firefox-extension-support.plan.md](./firefox-extension-support.plan.md) using strict **Red -> Green -> Refactor** Test-Driven Development so Shader Avatar builds, audits, and installs cleanly as a Manifest V3 Firefox (`140+`) extension—both locally via `about:debugging` and as a deterministic AMO-ready `.xpi` archive—while fixing all Firefox runtime and AMO-linter incompatibilities without regressing existing Chrome Web Store (`extension/` → `dist/cws/`) or Safari (`dist/safari/`) targets.

## Scope

### In Scope

- **Synchronous permission helpers & options onboarding** (`src/extension/webext-api.js`, `extension/options.html`, `extension/options.js`): add `CALL_SITE_ORIGINS` and `requestCallSiteHostPermissions()`, invoke `requestLlmHostPermission()` / `requestCallSiteHostPermissions()` synchronously inside click handlers before any `await`, add `#grant-site-access-btn`, and update Chrome-specific `chrome.storage.*` UI copy in `extension/options.html` to browser-neutral wording (`storage.local` / `storage.sync`).
- **Firefox-safe popup UX & AMO linter compliance** (`src/extension/popup-controller.js`): replace `window.confirm()` on `#reset-defaults-btn` in action popups (when `deps.confirmFn` is not injected) with an accessible inline two-step `"Confirm Reset?"` flow + 5-second auto-revert timer, and replace `selectEl.innerHTML = ""` in `populateDeviceSelect()` with `replaceChildren()` / `textContent = ""`.
- **`AvatarEngine` `captureStream(0)` track fallback** (`src/avatar-engine.js`): verify the track returned by `canvas.captureStream(0)` exposes `typeof track.requestFrame === "function"`, stopping the unusable track and falling back to `canvas.captureStream(fps)` if not.
- **Background event-page async rejection safety** (`extension/background.js`): wrap async `runtime.onMessage` responders with `.catch()` so unexpected errors always invoke `sendResponse({ ok: false, error })` instead of hanging Firefox's promise-based `browser.runtime.sendMessage`.
- **Firefox build, audit & `.xpi` packager** (`scripts/build-firefox.js`): `createFirefoxManifest()`, `auditExtensionForFirefox()`, and `buildFirefoxExtension()` producing `dist/firefox/web-extension/`, `dist/firefox/shader-avatar-firefox-v<version>.xpi` (reusing `buildExtension` and `buildZipArchive`), and SHA-256 `dist/firefox/release-manifest.json`.
- **Multi-target bundle sync & documentation**: rebuild `extension/`, `dist/cws/`, `dist/safari/`, and `dist/firefox/`; create `FIREFOX_EXTENSION.md` and update `INSTALL.md` and `README.md`.
- **Deterministic Deno tests** (happy & sad paths): new `tests/firefox-extension.test.js` plus targeted regression tests in `tests/webext-api.test.js`, `tests/popup-controller.test.js`, `tests/avatar-engine.test.js`, and `tests/extension-package.test.js`.

### Out of Scope

- Firefox for Android (`gecko_android`) layout or mobile WebRTC support.
- Direct AMO publishing/signing or adding Node.js/npm/`web-ext` as required build dependencies.
- Modifying standalone `index.html`, `extension/manifest.json` (CWS source manifest), or `safari/` Xcode project files.
- Supporting Firefox releases below `140.0` or adding `web_accessible_resources` script-tag fallback to Firefox.

---

## Requirements Traceability Matrix

| ID | Requirement / Risk | TDD Phase | Source File(s) | Target Test File(s) |
| --- | --- | --- | --- | --- |
| `FF-1` | Firefox `permissions.request` synchronous user-gesture requirement (`options.js` `llmSaveBtn`/`llmTestBtn` + `webext-api.js`) | Phase 1 | `src/extension/webext-api.js`, `extension/options.js` | `tests/webext-api.test.js`, `tests/firefox-extension.test.js` |
| `FF-2` | Firefox MV3 opt-in site-access onboarding & browser-neutral storage copy | Phase 1 | `extension/options.html`, `extension/options.js`, `src/extension/webext-api.js` | `tests/webext-api.test.js`, `tests/extension-package.test.js` |
| `FF-3` | Firefox popup `window.confirm()` focus-loss dismissal on **Reset Defaults** | Phase 2 | `src/extension/popup-controller.js` | `tests/popup-controller.test.js` |
| `FF-4` | AMO `addons-linter` `.innerHTML` warning in `populateDeviceSelect()` | Phase 2 | `src/extension/popup-controller.js` | `tests/popup-controller.test.js`, `tests/firefox-extension.test.js` |
| `FF-5` | `canvas.captureStream(0)` track missing `requestFrame()` in Gecko/non-Chromium browsers | Phase 3 | `src/avatar-engine.js` | `tests/avatar-engine.test.js` |
| `FF-6` | Unhandled async rejection hanging `browser.runtime.sendMessage` in background event page | Phase 4 | `extension/background.js` | `tests/firefox-extension.test.js` |
| `FF-7` | Firefox MV3 manifest (`background.scripts`, `gecko.id`, `strict_min_version: "140.0"`, `data_collection_permissions`), AMO audit, `.xpi` archive & SHA-256 `release-manifest.json` | Phase 5 | `scripts/build-firefox.js` | `tests/firefox-extension.test.js` |
| `FF-8` | Multi-target bundle sync (`extension/`, `dist/cws/`, `dist/safari/`, `dist/firefox/`) & docs (`FIREFOX_EXTENSION.md`, `INSTALL.md`, `README.md`) | Phase 6 | `scripts/build-extension.js`, `scripts/build-firefox.js`, `scripts/package-cws.js`, `scripts/build-safari.js`, docs | `tests/extension-package.test.js`, `tests/cws-package.test.js`, `tests/safari-extension.test.js`, `tests/firefox-extension.test.js` |

---

## TDD Workflow & Harness Rules

1. **Red**: Write or update failing `Deno.test` cases (covering both happy paths and realistic sad/edge paths) in each phase's target test file(s).
2. **Green**: Implement the smallest production change needed to satisfy the tested behavior without refactoring unrelated code.
3. **Refactor**: Keep comments minimal and intent-focused; never add file header comments to new files (`scripts/build-firefox.js`, `tests/firefox-extension.test.js`), and remove any existing top-of-file header comment if a modified file has one.
4. **Manual Verification Gate**: Per Luke's Coding Harness, the assistant writes/updates test files and production code without running `deno test` directly; Luke runs the listed `deno test --allow-read` and `deno check` commands manually.

---

## Ordered Phased TDD Implementation Steps

### Phase 1: Synchronous User-Gesture Permissions & Firefox Site-Access Onboarding
**Target Source**: `src/extension/webext-api.js`, `extension/options.html`, `extension/options.js`
**Target Tests**: `tests/webext-api.test.js`, `tests/extension-package.test.js`, `tests/firefox-extension.test.js`

#### Red — Tests to Write First
- **`tests/webext-api.test.js`**:
  - **Happy path — synchronous `requestLlmHostPermission`**: Call `requestLlmHostPermission("https://api.openai.com/v1", root)` without awaiting first and assert `api.permissions.request` call count is already `1` before the first microtask yields.
  - **Happy path — `requestCallSiteHostPermissions`**: Assert `api.permissions.request` is invoked synchronously with `{ origins: ["https://*/*", "http://localhost/*", "http://127.0.0.1/*"] }` and resolves `{ ok: true, granted: true, origins, standalone: false }`; when `api.permissions` is absent, returns `{ ok: true, granted: true, standalone: true }`.
  - **Sad paths — denied & rejected permission requests**: Assert returning `false` yields `{ ok: false, granted: false, error }` and a rejected promise yields `{ ok: false, granted: false, error }` without throwing.
- **`tests/firefox-extension.test.js`**:
  - **Options page user-gesture contract**: Evaluate `extension/options.js` against a mock DOM + `globalThis.browser` harness; assert clicking `#llm-save-btn`, `#llm-test-btn`, or `#grant-site-access-btn` invokes `browser.permissions.request` synchronously in the same turn (before any `storage.local.set` or `permissions.contains` promise resolves).
  - **Sad paths**:
    1. When permission is denied on Save, LLM config is still saved locally and `#llm-status` explains host access was not granted.
    2. When permission is denied on Test Connection, `TEST_LLM_CONNECTION` is not sent.
    3. Invalid endpoint URL (e.g. `http://example.com/v1`) surfaces a validation error without calling `permissions.request`.
- **`tests/extension-package.test.js`**:
  - Assert `extension/options.html` includes `id="grant-site-access-btn"`, passes all WCAG 2.2 AA label/structure checks, and avoids Chrome-only `chrome.storage` wording.

#### Green — Implementation Changes
- **`src/extension/webext-api.js`**: Export `CALL_SITE_ORIGINS = Object.freeze(["https://*/*", "http://localhost/*", "http://127.0.0.1/*"])` and `requestCallSiteHostPermissions(root = globalThis)` calling `api.permissions.request({ origins: [...CALL_SITE_ORIGINS] })` synchronously with zero `await` beforehand.
- **`extension/options.js`**: Read form values synchronously (`readLlmFormConfig()`), initiate `requestLlmHostPermission(rawConfig.endpointUrl)` synchronously as the first async call inside the `llmSaveBtn` and `llmTestBtn` click handlers (removing the pre-request `await saveLlmConfig` and `await hasLlmHostPermission`), then `await saveLlmConfig(rawConfig)` after the permission promise settles. Wire `#grant-site-access-btn` to call `requestCallSiteHostPermissions()` synchronously on click and display granted/denied feedback.
- **`extension/options.html`**: Add `<button id="grant-site-access-btn" type="button" class="action-btn">Grant Call Site Access</button>` inside `#permissions` and update `chrome.storage.local` / `chrome.storage.sync` prose to browser-neutral `storage.local` / `storage.sync`.

---

### Phase 2: Firefox Popup Safety — Inline Two-Step Reset Confirmation & AMO-Clean Device Picker
**Target Source**: `src/extension/popup-controller.js`
**Target Tests**: `tests/popup-controller.test.js`

#### Red — Tests to Write First
- **Conscious helper update** (`tests/popup-controller.test.js`): Update `createPopupEnv()` so `confirmFn` defaults to `options.confirmFn` when omitted (instead of always forcing `() => true`), and pass `confirmFn: () => true` explicitly in the existing single-step reset test at line 668 so existing behavior stays covered while new tests exercise `isActionPopup: true` with no injected `confirmFn`.
- **Happy path — inline two-step reset in action popup** (`isActionPopup: true`, no `confirmFn`, `win.confirm` spy throwing if called):
  - First click on `#reset-defaults-btn` arms confirmation: button text becomes `"Confirm Reset?"`, `#popup-status` announces `"Click Reset Defaults again within 5 seconds to confirm"`, settings/camera/storage remain untouched, and `win.confirm` is never called.
  - Second click performs full reset (`stopTestAudio`, `cameraCapture.stop`, `engine.resetCamera(true)`, restores `DEFAULT_AVATAR_SETTINGS`, reverts button text to `"Reset Defaults"`).
- **Sad / edge paths — inline reset**:
  1. Timer expiry (`flushTimers()` after `5000ms`) disarms `"Confirm Reset?"` back to `"Reset Defaults"` without resetting, so a subsequent click only re-arms.
  2. Dispatching `pagehide` while armed clears the pending confirmation timer cleanly (`timers.size === 0`).
  3. Standalone / injected `deps.confirmFn` returning `false` cancels reset cleanly; returning `true` resets in one step.
- **Happy & sad paths — `populateDeviceSelect` without `innerHTML`**:
  - Define a throwing setter on `audio-device` / `cam-device` `.innerHTML` and test both an element exposing `replaceChildren()` and a minimal mock exposing only `textContent` + `appendChild`.
  - Assert `refreshAudioDevices()` populates `"System Default"` plus real devices, filters out `"shader-avatar-cam"` and `"shader-avatar-mic"`, preserves `selectedId`, and never assigns `.innerHTML`.

#### Green — Implementation Changes
- **`src/extension/popup-controller.js`**:
  - Update `populateDeviceSelect()` to guard on `ownerDocument?.createElement` / `appendChild` (instead of `typeof selectEl.innerHTML === "string"`) and clear existing options via `if (typeof selectEl.replaceChildren === "function") selectEl.replaceChildren(); else selectEl.textContent = "";`.
  - Track `resetConfirmArmed` and `resetConfirmTimer` (cleaned up in `cleanup()`). Inside the `resetDefaultsBtn` click handler: when `isActionPopup && !deps.confirmFn`, run the two-step inline confirmation (arm `"Confirm Reset?"` + `5000ms` `scheduleTrackedTimeout` revert; reset on second click). Otherwise call `confirmFn(...)`.

---

### Phase 3: `AvatarEngine` `captureStream(0)` Track Capability Fallback
**Target Source**: `src/avatar-engine.js`
**Target Tests**: `tests/avatar-engine.test.js`

#### Red — Tests to Write First
- Update `createFakeWebGL2Canvas()` in `tests/avatar-engine.test.js` so fake tracks record `stopped: false` on `stop()` and support per-call `omitRequestFrame` (e.g., omitting `requestFrame` only when `fps === 0` or on all tracks).
- **Happy path — native manual `requestFrame()`**: With `globalThis.CanvasCaptureMediaStreamTrack = { prototype: { requestFrame() {} } }` (restored in `try/finally`) and a track exposing `requestFrame()`, `engine.captureStream(30)` calls `canvas.captureStream(0)` once and pumps frames via `track.requestFrame()`.
- **Sad path — track missing `requestFrame()`**: When `CanvasCaptureMediaStreamTrack.prototype.requestFrame` exists globally but `canvas.captureStream(0)` returns a track *without* `requestFrame()`, `engine.captureStream(30)` stops the zero-fps track (`stopped === true`), retries `canvas.captureStream(30)`, tracks the fallback track, and returns the fallback stream.
- **Edge path — empty video track list**: When `canvas.captureStream(0)` returns zero video tracks, falls back cleanly to `canvas.captureStream(fps)`.

#### Green — Implementation Changes
- **`src/avatar-engine.js`**: In `captureStream(fps = settings.fps)`, when `supportsManualFrame` is true, inspect `stream.getVideoTracks()`. If `tracks.length === 0 || !tracks.some((t) => typeof t.requestFrame === "function")`, stop any tracks on the zero-fps stream and re-capture via `canvas.captureStream(fps)`.

---

### Phase 4: Background Event-Page Async Rejection Safety
**Target Source**: `extension/background.js`
**Target Tests**: `tests/firefox-extension.test.js`

#### Red — Tests to Write First
- Create a deterministic test harness for `extension/background.js` with mocked `globalThis.browser` (`runtime.onMessage`, `runtime.onInstalled`, `storage`, `action`), restoring globals in `try/finally`.
- **Happy path**: `GENERATE_CUSTOM_SHADER`, `REPAIR_CUSTOM_SHADER`, `CANCEL_CUSTOM_SHADER`, and `TEST_LLM_CONNECTION` return `true` and deliver structured responses via `sendResponse`; unrecognized message types return `false`.
- **Sad paths**: Forced rejection inside `storage.local.set` / `storage.session.set` during `CANCEL_CUSTOM_SHADER` or inside `storage.local.get` / `testLlmConnection` during `TEST_LLM_CONNECTION` still calls `sendResponse({ ok: false, code: "INTERNAL", error: ... })` instead of throwing an unhandled rejection or hanging the channel.

#### Green — Implementation Changes
- **`extension/background.js`**: In `runtime.onMessage.addListener`, chain `.catch((err) => sendResponse({ ok: false, code: "INTERNAL", error: ... }))` on all four async message branches (`GENERATE_CUSTOM_SHADER`, `REPAIR_CUSTOM_SHADER`, `CANCEL_CUSTOM_SHADER`, `TEST_LLM_CONNECTION`).

---

### Phase 5: Firefox Manifest Transform, AMO Policy Audit & `.xpi` Packager
**Target Source**: `scripts/build-firefox.js`
**Target Tests**: `tests/firefox-extension.test.js`

#### Red — Tests to Write First
- **`createFirefoxManifest(chromeManifest)`**:
  - **Happy path**: Strips `minimum_chrome_version` and `version_name`, converts `background` to `{ scripts: ["background.js"], type: "module" }` with no `service_worker`, sets `browser_specific_settings.gecko` (`id: "shader-avatar@shaderavatar.app"`, `strict_min_version: "140.0"`, `data_collection_permissions: { required: ["none"] }`), retains `permissions`, `optional_host_permissions`, and `content_scripts` (`world: "MAIN"` & `world: "ISOLATED"`), omits `web_accessible_resources`, and does not mutate the input object.
- **`auditExtensionForFirefox(relFiles, baseDirUrl)`**:
  - **Happy path**: Passes on the built `dist/firefox/web-extension/` directory.
  - **Sad paths**: Throws clear errors when:
    - `manifest_version !== 3`
    - `background.service_worker` is present or `background.scripts` is missing/empty
    - `browser_specific_settings.gecko.id` is missing or invalid
    - `strict_min_version` is missing or `< 140`
    - `data_collection_permissions.required` is missing or empty
    - Referenced manifest files are missing
    - `content_scripts.matches` includes non-HTTPS / non-localhost origins
    - Packaged JS/HTML contains `eval(`, `new Function(`, `document.write(`, `.innerHTML =`, inline `<script>`, or remote script/stylesheet URLs
- **Packaged artifact checks**:
  - Every file in `dist/firefox/web-extension/` matches its path, byte size, and SHA-256 checksum in `dist/firefox/release-manifest.json`.
  - `dist/firefox/shader-avatar-firefox-v1.0.0.xpi` starts with PKZIP signature (`PK\x03\x04`), matches `xpiSizeBytes` and `xpiSha256`, places `manifest.json` at ZIP root, contains `background.js`, `content-script.js`, `page-bridge.js`, `popup.html`, and `options.html`, and excludes `extension/`, `.DS_Store`, `tests/`, and dotfiles.
  - Zero packaged JS files under `dist/firefox/web-extension/` contain `.innerHTML`.

#### Green — Implementation Changes
- Create `scripts/build-firefox.js` (no file header comment) exporting `DEFAULT_GECKO_ID`, `MIN_FIREFOX_VERSION`, `createFirefoxManifest`, `auditExtensionForFirefox`, and `buildFirefoxExtension`:
  - Calls `buildExtension()` from `./build-extension.js`.
  - Copies clean production files from `extension/` into `dist/firefox/web-extension/`.
  - Writes Firefox-tailored `manifest.json`.
  - Runs `auditExtensionForFirefox()`.
  - Packages deterministic `dist/firefox/shader-avatar-firefox-v<version>.xpi` reusing `buildZipArchive` from `./package-cws.js`.
  - Writes SHA-256 metadata to `dist/firefox/release-manifest.json`.

---

### Phase 6: Multi-Target Bundle Sync & Documentation
- Rebuild all targets so `extension/lib/*`, `extension/page-bridge.js`, `dist/cws/*`, `dist/safari/*`, and `dist/firefox/*` stay synchronized and SHA-256 valid:
  - `deno run --allow-read --allow-write scripts/build-extension.js`
  - `deno run --allow-read --allow-write scripts/build-firefox.js`
  - `deno run --allow-read --allow-write scripts/package-cws.js`
  - `deno run --allow-read --allow-write --allow-run scripts/build-safari.js --no-xcode`
- Create `FIREFOX_EXTENSION.md` covering architecture, Gecko MV3 manifest & runtime differences, `about:debugging` testing, optional `web-ext lint` / `web-ext sign`, and AMO submission guidance.
- Update `INSTALL.md` (add Firefox to Prerequisites, add `about:debugging` local test install, add AMO / signed `.xpi` production install, add Firefox troubleshooting entries).
- Update `README.md` (mention Firefox alongside Chrome & Safari, add `FIREFOX_EXTENSION.md`, `scripts/build-firefox.js`, `dist/firefox/`, and `tests/firefox-extension.test.js` to Project Structure and Build commands).
- Verify `store/PRIVACY_POLICY.md` retains all strings checked by `tests/cws-package.test.js` (`Limited Use`, `chrome.storage.sync`).

---

## Files / Areas Likely to Be Touched

- **New source, doc & test files**:
  - `scripts/build-firefox.js`
  - `tests/firefox-extension.test.js`
  - `FIREFOX_EXTENSION.md`
- **Modified source, doc & test files**:
  - `src/extension/webext-api.js`
  - `extension/options.html`
  - `extension/options.js`
  - `src/extension/popup-controller.js`
  - `src/avatar-engine.js`
  - `extension/background.js`
  - `INSTALL.md`
  - `README.md`
  - `tests/webext-api.test.js`
  - `tests/popup-controller.test.js`
  - `tests/avatar-engine.test.js`
  - `tests/extension-package.test.js`
- **Rebuilt / synced artifacts**:
  - `extension/page-bridge.js`, `extension/lib/*`
  - `dist/firefox/web-extension/*`, `dist/firefox/shader-avatar-firefox-v1.0.0.xpi`, `dist/firefox/release-manifest.json`
  - `dist/cws/*`
  - `dist/safari/*`

---

## Edge Cases, Risks & Pitfalls

1. **`permissions.request` gesture loss across `await`**: Any `await` (including `saveLlmConfig` or `permissions.contains`) before `permissions.request()` causes Firefox to reject with `Error: permissions.request may only be called from a user input handler`.
2. **Popup focus-loss dismissal on `window.confirm()`**: Keep the existing `tests/popup-controller.test.js` reset test passing when `confirmFn` is explicitly injected while ensuring the action-popup default path (`isActionPopup: true`, no `confirmFn`) uses inline two-step confirmation with zero `window.confirm()` calls.
3. **`populateDeviceSelect` mock DOM compatibility**: `makeElement()` in `tests/popup-controller.test.js` lacks `replaceChildren()`, so `populateDeviceSelect()` must fall back to `textContent = ""` when `replaceChildren` is unavailable.
4. **Testing ES-module `extension/background.js`**: Because `background.js` imports `./lib/...` at module top level, mock `globalThis.browser` before dynamic import (or extract a small testable handler helper) and restore globals in `try/finally` so tests stay isolated.
5. **Global `CanvasCaptureMediaStreamTrack` cleanup**: Restore `globalThis.CanvasCaptureMediaStreamTrack` in `try/finally` inside `tests/avatar-engine.test.js` so later tests are never polluted.
6. **CWS regression assertions**: `tests/cws-package.test.js` asserts `chrome.storage.sync` in `store/PRIVACY_POLICY.md` and verifies `dist/cws/release-manifest.json` SHA-256 digests; re-run `scripts/package-cws.js` and `scripts/build-safari.js --no-xcode` after editing shared files in `src/` or `extension/`.
7. **Firefox MV3 host permissions in `about:debugging`**: Temporary MV3 add-ons may start with site access disabled until enabled under `about:addons` → **Shader Avatar** → **Permissions** or via **Setup & Privacy → Grant Call Site Access**.
8. **Permanent Gecko add-on ID**: Finalize `browser_specific_settings.gecko.id` (placeholder: `shader-avatar@shaderavatar.app`) before the first AMO submission because AMO permanently locks the ID after initial upload.

---

## Verification

### Automated Unit Tests & Type Check (for Luke to run manually)

- Per-phase focused runs:
  - `deno test --allow-read tests/webext-api.test.js`
  - `deno test --allow-read tests/popup-controller.test.js`
  - `deno test --allow-read tests/avatar-engine.test.js`
  - `deno test --allow-read tests/firefox-extension.test.js`
  - `deno test --allow-read tests/extension-package.test.js tests/cws-package.test.js tests/safari-extension.test.js`
- Full test suite & type check:
  - `deno test --allow-read`
  - `deno check src/*.js src/shaders/*.js src/llm/*.js src/extension/*.js scripts/*.js`

### Build & Optional Linter Commands

```bash
deno run --allow-read --allow-write scripts/build-extension.js
deno run --allow-read --allow-write scripts/build-firefox.js
deno run --allow-read --allow-write scripts/package-cws.js
deno run --allow-read --allow-write --allow-run scripts/build-safari.js --no-xcode
# Optional maintainer lint check (Node.js/npm not required for build):
npx --yes web-ext lint -s dist/firefox/web-extension
```

### Manual Firefox Browser Verification Checklist

1. Load `dist/firefox/web-extension/manifest.json` via `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** and verify zero manifest warnings or errors.
2. Enable site access under `about:addons` → **Shader Avatar** → **Permissions**, or click **Setup & Privacy → Grant Call Site Access**.
3. Open the popup and verify WebGL2 preview, **Test Mic**, **Test Camera**, two-step **Reset Defaults** (confirming the popup stays open and timer expiry reverts), and `storage.sync` persistence across reload.
4. Open `options.html`, click **Save & Grant Host Access** and **Test Connection**, and confirm Firefox's optional host-permission prompt succeeds with no user-input-handler error.
5. Start Custom AI shader generation in the popup, close and reopen the popup mid-request, and confirm progress/promotion completes via `background.js`.
6. Test a live WebRTC call (`https://webrtc.github.io/samples/src/content/getusermedia/gum/`, Jitsi, or Google Meet) in both **Replace Default Camera** and **Virtual Device Only** modes, switch shaders mid-call, toggle **Avatar On/Off**, and verify background tab keep-alive.
