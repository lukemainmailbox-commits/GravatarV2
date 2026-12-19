# PWA & Browser Extension Feature Parity — TDD Implementation Plan

> Specification / architecture plan: [pwa-extension-parity.plan.md](./pwa-extension-parity.plan.md)

## Goal

Implement [pwa-extension-parity.plan.md](./pwa-extension-parity.plan.md) using strict **Red -> Green -> Refactor** Test-Driven Development so the standalone offline Progressive Web App (`index.html`, `manifest.webmanifest`, `sw.js`, `scripts/build-pwa.js`, and shared `src/` modules) achieves full browser-extension feature parity—Custom AI shaders with hardware-enforced camera blur, BYOK/local LLM setup & privacy controls, persistent storage & cross-tab sync, portable `.json` profiles, microphone processing modes, Avatar On/Off camera passthrough, and 16:9 output / `?clean=1` Clean Feed—without introducing external dependencies, breaking WCAG 2.2 AA or offline operation, or regressing existing Chrome, Firefox, or Safari extension targets.

## Scope

### In Scope

- **Persistent local storage & extension-compatible profiles** (`src/pwa-storage.js`): `localStorage` persistence (`shaderAvatarSettings`, `shaderAvatarCustomShader`, `shaderAvatarLlmConfig`, `shaderAvatarPwaExtras`), 250ms trailing debounce + immediate `flush()`, monotonic `_updatedAt` reconciliation, `clearLlmApiKey()`, `.json` export/import (excluding `apiKey`, compatible with extension-exported profiles), private-mode/quota safety, and cross-tab `storage` event sync.
- **Direct in-browser Custom AI shader controller** (`src/pwa-custom-controller.js`): `generateShader()` via `AbortController`, pre-compile `INVALID_GLSL` repair, up to 2 WebGL2 compile-error repair retries, atomic promote + `previousGlsl` **Revert**, manual **Apply GLSL** / **Reset Starter**, `testLlmConnection()`, and offline/CORS (`OLLAMA_ORIGINS`) error handling.
- **PWA UI, WebGL2 custom pipeline, audio modes, passthrough & Clean Feed** (`index.html`): 4th **Custom** tab (`#tab-custom`, `#controls-custom`, `#custom` hash, key `4`), `programs.custom` + `programs.cameraPrep` + `cameraInputTarget` (`TEXTURE3`), all 15 `CUSTOM_SHADER_UNIFORMS`, `clearCameraTexture()`, `webglcontextlost` recovery to `voice`, `#audio-mode` (`passthrough` / `studio` / `mute`) + `#audio-hint` via `createAvatarAudioPipeline`, `#avatar-enabled-btn` raw camera passthrough/dark standby, Output Resolution (`auto` / `720p` / `480p` / `360p`) & FPS cap (`Auto` / `24` / `30` / `60`), `?clean=1` borderless Clean Feed, portable profile actions, and in-app **LLM Setup & Privacy** panel.
- **PWA manifest, Service Worker & build audit** (`manifest.webmanifest`, `sw.js`, `scripts/build-pwa.js`): `#custom` shortcut, full expanded `PRECACHE_ASSETS` list covering all direct & transitive `src/` imports, updated `auditPwa()` shortcut check, deterministic `CACHE_VERSION` stamp, and `dist/pwa/` staging.
- **Deterministic Deno tests** (happy & sad paths): new `tests/pwa-storage.test.js` and `tests/pwa-custom-controller.test.js`, plus updates to `tests/accessibility.test.js`, `tests/shader-contract.test.js`, `tests/pwa-package.test.js`, and `tests/pwa-service-worker.test.js`.
- **Documentation sync**: `README.md`, `INSTALL.md`, and `PRODUCT_VISION.md`.

### Out of Scope

- Third-party tab WebRTC interception (`page-bridge.js`, `Call Mode`, `Grant Call Site Access`, toolbar badge, active-tab status—impossible in a PWA due to browser sandbox isolation; addressed via `?clean=1` Clean Feed for OBS Virtual Camera / screen share).
- Tier 3 OS-level native virtual camera drivers (`CMIOExtension` / `v4l2loopback`).
- Cloud sync, backend LLM proxies, or npm/bundler build dependencies.
- Any changes to `extension/`, `src/extension/`, `scripts/build-extension.js`, `dist/cws/`, `dist/firefox/`, or `safari/`.

---

## Requirements Traceability Matrix

| ID | Requirement / Risk | TDD Phase | Source File(s) | Target Test File(s) |
| --- | --- | --- | --- | --- |
| `PWA-1` | Persistent `localStorage` settings, monotonic `_updatedAt`, 250ms debounce, private-mode/quota safety, cross-tab `storage` sync | Phase 1 | `src/pwa-storage.js` | `tests/pwa-storage.test.js` |
| `PWA-2` | Portable `.json` profile export/import (extension-compatible, `apiKey` strictly excluded) & `clearLlmApiKey()` | Phase 1 | `src/pwa-storage.js` | `tests/pwa-storage.test.js` |
| `PWA-3` | Direct in-browser Custom AI generation, pre-compile `INVALID_GLSL` repair, up to 2 WebGL2 compile-error repair retries, Cancel & Revert | Phase 2 | `src/pwa-custom-controller.js` | `tests/pwa-custom-controller.test.js` |
| `PWA-4` | Manual GLSL Apply/Reset, `testLlmConnection()`, offline remote guard (localhost allowed offline), CORS / `OLLAMA_ORIGINS` error guidance | Phase 2 | `src/pwa-custom-controller.js` | `tests/pwa-custom-controller.test.js` |
| `PWA-5` | 4th **Custom** tab, WebGL2 `programs.custom` + `programs.cameraPrep` (`TEXTURE3` hardware privacy blur), `clearCameraTexture`, `webglcontextlost` recovery | Phase 3 | `index.html` | `tests/shader-contract.test.js`, `tests/accessibility.test.js` |
| `PWA-6` | Microphone processing modes (`passthrough` / `studio` / `mute`) via `createAvatarAudioPipeline` + `#audio-hint`, and `#avatar-enabled-btn` raw camera passthrough/standby | Phase 3 | `index.html` | `tests/shader-contract.test.js`, `tests/accessibility.test.js` |
| `PWA-7` | Output resolution (`auto` / `720p` / `480p` / `360p`), FPS cap (`Auto` / `24` / `30` / `60`), `?clean=1` Clean Feed, portable profile UI, & in-app LLM Setup & Privacy panel (WCAG 2.2 AA) | Phase 3 | `index.html` | `tests/accessibility.test.js`, `tests/shader-contract.test.js` |
| `PWA-8` | `#custom` manifest shortcut, expanded `sw.js` `PRECACHE_ASSETS` (zero precache drift), `sw.js` LLM `POST` bypass + `?clean=1` / `#custom` offline navigation, & `auditPwa()` | Phase 4 | `manifest.webmanifest`, `sw.js`, `scripts/build-pwa.js` | `tests/pwa-package.test.js`, `tests/pwa-service-worker.test.js` |
| `PWA-9` | Fresh `dist/pwa/` staging (`release-manifest.json` SHA-256) & docs sync (`README.md`, `INSTALL.md`, `PRODUCT_VISION.md`) | Phase 5 | `dist/pwa/*`, docs | `tests/pwa-package.test.js` |

---

## TDD Workflow & Harness Rules

1. **Red**: Write or update failing deterministic `Deno.test` cases (covering both happy paths and realistic sad/edge paths) in each phase's target test file(s) before touching production code.
2. **Green**: Implement the smallest production change needed to satisfy the tested behavior without refactoring unrelated code.
3. **Refactor**: Keep comments minimal and intent-focused; never add file header comments to new files (`src/pwa-storage.js`, `src/pwa-custom-controller.js`, `tests/pwa-storage.test.js`, `tests/pwa-custom-controller.test.js`), and remove any existing top-of-file header comment if a modified file has one.
4. **Manual Verification Gate**: Per Luke's Coding Harness, the assistant writes/updates test files and production code without running `deno test` directly; Luke runs the listed `deno test --allow-read` and `deno check` commands manually.

---

## Ordered Phased TDD Implementation Steps

### Phase 1: Persistent Local Storage, Extension Profile Compatibility & Cross-Tab Sync
**Target Source**: `src/pwa-storage.js`
**Target Tests**: `tests/pwa-storage.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Loads defaults (`DEFAULT_AVATAR_SETTINGS`, empty custom shader record, default LLM config, `DEFAULT_PWA_EXTRAS`) when `localStorage` is empty.
  - Saves and reloads round-trip state across `shaderAvatarSettings`, `shaderAvatarCustomShader`, `shaderAvatarLlmConfig`, and `shaderAvatarPwaExtras`.
  - Coalesces rapid slider drags with a **250ms trailing debounce** (fake timer harness) and persists immediately when `flush()` is called.
  - Persists toggles, selects, shader switches, and profile updates immediately without waiting for debounce.
  - Tracks monotonic `_updatedAt` timestamps and ignores stale updates older than already-observed writes.
  - `clearLlmApiKey()` clears only `apiKey` while preserving `provider`, `endpointUrl`, and `model`.
  - `exportProfileJson()` emits formatted `serializeAvatarSettings` output including validated `customGlsl` and optional non-breaking `pwa` extras, and **strictly excludes `apiKey`**.
  - `importProfileJson()` accepts both PWA-exported profiles and browser-extension-exported `.json` profiles (missing `pwa` block falls back to existing/default extras without error).
  - Cross-tab `storage` event listener notifies subscribers for managed keys (`shaderAvatarSettings`, `shaderAvatarCustomShader`, `shaderAvatarPwaExtras`) and ignores unrelated keys.
  - `destroy()` removes the `storage` event listener and clears pending debounce timers.
- **Sad / edge paths**:
  - Unavailable or `null` `localStorage` returns defaults and handles writes safely without throwing.
  - `QuotaExceededError` thrown from `setItem` is caught safely without crashing the caller.
  - Corrupt JSON or non-object JSON (e.g., `"[]"` or `"{bad"`) falls back cleanly to defaults.
  - Out-of-range numeric settings (e.g., `gain: 99`, `opacity: -1`, invalid `fps`) are clamped/sanitized on both load and save.
  - `importProfileJson()` rejects empty text, malformed JSON, array JSON, and invalid `customGlsl` with explicit `{ ok: false, error }` responses.
  - Repeated calls to `flush()` and `destroy()` are idempotent no-ops.

#### Green — Implementation Changes
- Create `src/pwa-storage.js` (no file header comments) exporting `PWA_EXTRAS_STORAGE_KEY`, `DEFAULT_PWA_EXTRAS`, `sanitizePwaExtras`, and `createPwaStorage(options)`.
- Reuse `DEFAULT_AVATAR_SETTINGS`, `sanitizeAvatarSettings`, `serializeAvatarSettings`, and `parseAvatarSettings` from `./avatar-settings.js`, and keep `shaderAvatarSettings`, `shaderAvatarCustomShader`, and `shaderAvatarLlmConfig` aligned with extension storage keys.
- Accept `{ storage, eventTarget, setTimeoutFn, clearTimeoutFn, nowFn }` via dependency injection so tests remain 100% deterministic with zero real timers or global mutations.

---

### Phase 2: Direct In-Browser Custom AI Shader Controller & Auto-Repair Loop
**Target Source**: `src/pwa-custom-controller.js`
**Target Tests**: `tests/pwa-custom-controller.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Successful `generate(prompt)` calls `generateShaderFn`, compiles via `compileShaderFn`, atomically promotes the shader into `customRecord` (preserving the prior shader in `previousGlsl`), and emits `onStateChange` transitions (`generating` → `idle` / ready).
  - Pre-compile static validation failure (`code: "INVALID_GLSL"` with `rawGlsl`) automatically triggers a repair request before WebGL2 compilation.
  - WebGL2 compile error on initial generation automatically retries repair #1 and succeeds when retry #1 compiles cleanly.
  - Failing compile repair #1 triggers repair #2 and promotes cleanly when retry #2 compiles.
  - `cancel()` aborts the active `AbortController` mid-flight, resets busy status to `idle`, and leaves the previously active shader intact.
  - `revert()` compiles and restores `previousGlsl` and swaps the record cleanly.
  - `applyManualGlsl(code)` validates, compiles, promotes, and preserves `previousGlsl`.
  - `resetStarter()` clears custom GLSL back to `DEFAULT_CUSTOM_FRAGMENT_SHADER`.
  - `testConnection(config)` validates connectivity and reports success.
  - Offline local endpoints (`http://localhost:11434/v1` and `http://127.0.0.1:11434/v1`) are allowed even when `isOnline() === false`.
- **Sad / edge paths**:
  - Empty or whitespace-only prompt is rejected before calling `generateShaderFn`.
  - Missing API key on a provider requiring one returns an actionable setup error without making a network request.
  - Hard failure after 2 WebGL2 compile-error repair retries rolls back the WebGL program to the last working shader (`compileShaderFn(priorGlsl)`) and sets `status: "error"` with the compiler error detail.
  - Starting a second `generate()` while one is in flight aborts the previous request and ignores its late settlement.
  - `applyManualGlsl()` with invalid or uncompilable GLSL preserves the active shader and returns `{ ok: false, error }`.
  - `revert()` when `previousGlsl` is empty is a safe no-op.
  - `isOnline() === false` with a remote `https://` endpoint fails fast with a clear offline message without invoking `generateShaderFn` or `testConnectionFn`.
  - `NETWORK` / CORS `TypeError` failures normalize into actionable CORS / `OLLAMA_ORIGINS` troubleshooting guidance.
  - `testConnection()` surfaces `AUTH`, `CONFIG_ERROR`, and `TIMEOUT` errors cleanly.
  - `destroy()` aborts in-flight requests and suppresses late resolutions.

#### Green — Implementation Changes
- Create `src/pwa-custom-controller.js` (no file header comments) exporting `createPwaCustomController(options)`.
- Accept `{ storage, generateShaderFn, testConnectionFn, compileShaderFn, getActiveCustomGlsl, isOnline, onStateChange, nowFn }` via dependency injection.
- Reuse `generateShader`, `testLlmConnection`, `LLM_PROVIDERS`, and `sanitizeLlmConfig` from `./llm/shader-llm-client.js`, `validateCustomGlsl` from `./shaders/custom-shader-validator.js`, and `DEFAULT_CUSTOM_FRAGMENT_SHADER` from `./shaders/avatar-shaders.js`.

---

### Phase 3: PWA Custom Shader UI, WebGL2 Pipeline, Audio Modes, Passthrough, Output & LLM Setup Panel
**Target Source**: `index.html`
**Target Tests**: `tests/accessibility.test.js`, `tests/shader-contract.test.js`

#### Red — Tests to Write First
- **`tests/accessibility.test.js`**:
  - Verify all 4 shader tabs (`horizon`, `singularity`, `voice`, `custom`) define `id`, `role="tab"`, `aria-controls`, linked `role="tabpanel"` with `aria-labelledby`, and roving `tabIndex`.
  - Extend the form-label audit regex from `<(input|select)\b` to `<(input|select|textarea)\b` so `#custom-prompt`, `#custom-glsl-editor`, `#import-file`, `#audio-mode`, `#output-resolution`, `#output-fps`, `#llm-provider`, `#llm-endpoint`, `#llm-model`, and `#llm-api-key` are all verified to have an associated `<label for="...">` or `aria-label`.
  - Verify `#avatar-enabled-btn` exposes `aria-pressed="true"`, `#audio-hint` exists, `#llm-setup-btn` and `#llm-setup-panel` exist, `#llm-status` exposes `role="status"` and `aria-live="polite"`, `#llm-api-key` uses `type="password"` and `autocomplete="off"`, `#export-btn`, `#import-btn`, `#reset-defaults-btn`, and `#clean-feed-btn` exist, and `body.clean-feed` CSS rules hide chrome while expanding `#canvas-frame`.
  - Confirm existing invariants remain unbroken: single `<script type="module">`, fluid `max-width: 800px` (no fixed `width: 800px;`), `:focus-visible`, `@media (forced-colors: active)`, `@media (prefers-reduced-motion: reduce)`, and single-key shortcuts (`1`–`4`, `F`, `P`) gated on `#shortcuts-toggle` and ignored inside `INPUT`, `SELECT`, and `TEXTAREA`.
- **`tests/shader-contract.test.js`**:
  - Verify `#audio-bar` and `#camera-bar` remain positioned before all 4 `#controls-*` panels (including `#controls-custom`).
  - Verify `#controls-custom` is a `<div id="controls-custom"...>` before `footer.hint` containing `data-audio-toggle="custom"` and `data-camera-toggle="custom"`.
  - Verify the single `<script type="module">` imports `DEFAULT_CUSTOM_FRAGMENT_SHADER`, `CAMERA_PREP_FRAGMENT_SHADER`, `clearCameraTexture`, `createAvatarAudioPipeline`, `createPwaStorage`, and `createPwaCustomController`.
  - Verify `programs.custom` and `programs.cameraPrep` compile and bind all 15 `CUSTOM_SHADER_UNIFORMS` plus every uniform in `CAMERA_PREP_FRAGMENT_SHADER`.
  - Verify `TEXTURE3` is unbound before rendering into `cameraInputTarget.fbo`, `clearCameraTexture(gl, cameraTex)` is invoked when camera turns off or is opted out, `webglcontextlost` falls back to `"voice"`, `?clean=1` Clean Feed wiring exists, and `rawDt` is still passed to `analyzer.update(...)`.

#### Green — Implementation Changes (`index.html`)
- Add `#tab-custom` (updating shortcuts checkbox label to `Single-key shortcuts (1–4, F, P)`) and `<div id="controls-custom" ...>` (prompt textarea + `0/500` counter, 4 starter preset chips from `STARTER_AVATAR_PROMPTS`, **Generate Avatar** / **Cancel** / **Revert**, status line, LLM setup CTA, collapsible **View / Edit GLSL** editor with **Apply GLSL** / **Reset Starter**, **Sound** and **Camera** toggles, **Reset View**).
- Add `#audio-mode` (`Clean Passthrough`, `Studio Voice`, `Mute (Standby)`) and `#audio-hint` to `#audio-bar`.
- Add `#avatar-enabled-btn` (`Avatar On` / `Avatar Off`, `aria-pressed="true"`) to `<header> .meta`.
- Add compact **Output & Profile** bar: Resolution (`auto` 4:3 default `800×600`, `720p`, `480p`, `360p`), FPS cap (`0` = Auto, `24`, `30`, `60`), **Clean Feed** pop-out (`./index.html?clean=1`), **Export JSON**, **Import JSON** (+ `.sr-only` `#import-file`), **Reset Defaults**, and **Setup & Privacy** toggle.
- Add collapsible / `<dialog>` `#llm-setup-panel` mirroring `extension/options.html` (4 providers, endpoint, model, password API key with `autocomplete="off"`, **Save**, **Test Connection**, **Clear API Key**, `#llm-status`, CORS / `OLLAMA_ORIGINS` and offline guidance, Privacy & Security Guarantee, and browser extension note for in-tab WebRTC calls).
- Add `body.clean-feed` CSS rules and `@media (forced-colors: active)` coverage for all new controls.
- Inside the **existing single** `<script type="module">` block: wire `programs.custom`, `programs.cameraPrep`, `cameraInputTarget` (`TEXTURE3`), atomic `setCustomShader()`, `clearCameraTexture()`, `webglcontextlost` recovery, `Avatar On/Off` raw camera passthrough / dark standby branch, resolution aspect-ratio & FPS cap gating, `createAvatarAudioPipeline` for mic modes, `pwaStorage` hydration/debounced saves/cross-tab sync, `pwaCustomController` actions, key `4`, `#custom` hash handling, and `?clean=1` Clean Feed initialization.

---

### Phase 4: PWA Manifest, Offline Service Worker & Build Audit Updates
**Target Source**: `manifest.webmanifest`, `sw.js`, `scripts/build-pwa.js`
**Target Tests**: `tests/pwa-package.test.js`, `tests/pwa-service-worker.test.js`

#### Red — Tests to Write First
- **`tests/pwa-package.test.js`**:
  - Assert `manifest.webmanifest` declares all 4 shader shortcuts (`#horizon`, `#singularity`, `#voice`, `#custom`).
  - Assert `collectHtmlModuleGraph()` discovers all 7 newly imported modules (`./src/pwa-storage.js`, `./src/pwa-custom-controller.js`, `./src/avatar-settings.js`, `./src/avatar-audio-pipeline.js`, `./src/shaders/custom-shader-validator.js`, `./src/llm/shader-prompt.js`, `./src/llm/shader-llm-client.js`) and every one is present in `sw.js` `PRECACHE_ASSETS`.
  - Sad paths: assert `auditPwa()` rejects a manifest missing the `#custom` shortcut, and rejects a `sw.js` missing a transitive import (e.g., `./src/llm/shader-llm-client.js`).
- **`tests/pwa-service-worker.test.js`**:
  - Assert `POST` requests to remote LLM APIs (e.g., `https://api.openai.com/v1/chat/completions`) and local `http://localhost:11434/v1/chat/completions` are ignored (neither intercepted nor cached).
  - Assert offline navigations to `./index.html?clean=1` and `./index.html#custom` resolve from the cache via `{ ignoreSearch: true }`.

#### Green — Implementation Changes
- **`manifest.webmanifest`**: Add the **Custom AI** shortcut entry (`url: "./index.html#custom"`).
- **`sw.js`**: Add all 7 newly imported `src/` modules to `PRECACHE_ASSETS` (keeping `CACHE_PREFIX` and `fetch` bypass rules intact).
- **`scripts/build-pwa.js`**: Update `requiredHashes` in `auditPwa()` from `["#horizon", "#singularity", "#voice"]` to `["#horizon", "#singularity", "#voice", "#custom"]`.

---

### Phase 5: PWA Build Staging, Integrity Sync & Documentation
**Target Source**: `dist/pwa/*`, `README.md`, `INSTALL.md`, `PRODUCT_VISION.md`

- Run `./build-pwa.sh` (or `deno run --allow-read --allow-write scripts/build-pwa.js`) to re-stamp `sw.js` `CACHE_VERSION`, confirm `auditPwa()` passes, and stage all new modules into `dist/pwa/` with fresh SHA-256 checksums in `dist/pwa/release-manifest.json`.
- Update `README.md`, `INSTALL.md`, and `PRODUCT_VISION.md` to document the 4-shader PWA (Custom AI, BYOK/local LLM CORS & offline caveats, persistent/portable profiles, audio modes, Avatar On/Off passthrough, and `?clean=1` Clean Feed).
- Confirm `extension/`, `src/extension/`, `dist/cws/`, `dist/firefox/`, and `safari/` remain untouched.

---

## Files / Areas Likely to Be Touched

- **New source & test files**:
  - `src/pwa-storage.js`
  - `src/pwa-custom-controller.js`
  - `tests/pwa-storage.test.js`
  - `tests/pwa-custom-controller.test.js`
- **Modified source, doc & test files**:
  - `index.html`
  - `manifest.webmanifest`
  - `sw.js`
  - `scripts/build-pwa.js`
  - `tests/accessibility.test.js`
  - `tests/shader-contract.test.js`
  - `tests/pwa-package.test.js`
  - `tests/pwa-service-worker.test.js`
  - `README.md`
  - `INSTALL.md`
  - `PRODUCT_VISION.md`
- **Rebuilt / staged artifacts (gitignored)**:
  - `dist/pwa/*`
  - `dist/pwa/release-manifest.json`

---

## Edge Cases, Risks & Pitfalls

1. **Single `<script type="module">` & panel-slicing regexes**: Both `tests/accessibility.test.js` and `tests/shader-contract.test.js` match the primary script via `/<script\s+type="module">([\s\S]*?)<\/script>/` and slice `#controls-*` panels up to the next `<div id="controls-` or `class="hint"`. Keep all module code inside the single existing script tag and declare `#controls-custom` as `<div id="controls-custom"...>` before `footer.hint`.
2. **Deterministic unit tests**: Mock timers, `localStorage`, `storage` events, `fetch`, and `isOnline()` in `tests/pwa-storage.test.js` and `tests/pwa-custom-controller.test.js`; never rely on real wall-clock waits or network calls, and restore globals in `try/finally`.
3. **Browser CORS vs. MV3 host permissions**: Standalone PWAs are subject to browser CORS rules. Remote Gemini, OpenAI, and Anthropic (`anthropic-dangerous-direct-browser-access`) work directly; local Ollama requires configuring `OLLAMA_ORIGINS` for the PWA origin.
4. **Offline remote vs. offline localhost**: Block remote `https://` LLM requests cleanly when `navigator.onLine === false`, while permitting `http://localhost` and `http://127.0.0.1` offline. Saved Custom GLSL shaders must continue rendering 100% offline.
5. **Credential & storage safety**: Never include `apiKey` in exported `.json` files, URLs, or console logs. Handle unavailable `localStorage`, `QuotaExceededError`, and malformed JSON without throwing.
6. **Hardware privacy blur & GPU recovery**: Unbind `TEXTURE3` before rendering into `cameraInputTarget.fbo` to avoid WebGL feedback loops; call `clearCameraTexture(gl, cameraTex)` on camera off/opt-out; handle `webglcontextlost` with `preventDefault()` and fallback to `voice`.
7. **Precache drift**: Every direct and transitive ES module imported by `index.html` must appear in `sw.js` `PRECACHE_ASSETS` (enforced by `auditPwa()`).
8. **Zero extension regression**: Keep `extension/`, `src/extension/`, `dist/cws/`, `dist/firefox/`, and `safari/` completely untouched.

---

## Verification

### Automated Unit Tests & Type Check (for Luke to run manually)

- Per-phase focused runs:
  - `deno test --allow-read tests/pwa-storage.test.js`
  - `deno test --allow-read tests/pwa-custom-controller.test.js`
  - `deno test --allow-read tests/accessibility.test.js tests/shader-contract.test.js`
  - `deno test --allow-read tests/pwa-package.test.js tests/pwa-service-worker.test.js`
- Full test suite & type check:
  - `deno test --allow-read`
  - `deno check src/*.js src/shaders/*.js src/llm/*.js scripts/build-pwa.js`

### Build Command

```bash
./build-pwa.sh        # or: deno run --allow-read --allow-write scripts/build-pwa.js
```

### Manual Browser & Offline Verification Checklist

1. Run `./build-pwa.sh --serve` and open `http://localhost:8123/`.
2. Open **Setup & Privacy**, configure an LLM provider, click **Test Connection**, switch to **Custom**, pick a starter chip, click **Generate Avatar**, test **Cancel** and **Revert**, and test **View / Edit GLSL** (**Apply GLSL** with both valid and intentionally broken GLSL to confirm safe rollback).
3. Reload the page and confirm all settings, active shader, custom GLSL, and LLM configuration persist; verify **Clear API Key** removes the stored key.
4. Click **Export JSON** and confirm `apiKey` is absent from the downloaded file; click **Reset Defaults**, then **Import JSON** (and test importing a `.json` profile exported from the browser extension).
5. Test **Mic Mode** (`Clean Passthrough`, `Studio Voice`, `Mute (Standby)` dimming **Voice Orb** with `#audio-hint`) and **Avatar On / Off** (raw camera passthrough when camera is on, dark standby when camera is off).
6. Select **720p (16:9)** + **30 FPS** and open **Clean Feed** (`?clean=1`) in a second window; verify changing shaders and sliders in the main window updates the Clean Feed live.
7. Stop the server (offline mode), relaunch the installed PWA, and confirm all 4 shaders (including the saved Custom GLSL shader), camera/mic, and profile export/import work offline while remote LLM generation shows a clear offline message.
