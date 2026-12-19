# PWA & Browser Extension Feature Parity Plan

## Goal

Update the standalone offline Progressive Web App (`index.html`, `manifest.webmanifest`, `sw.js`, `scripts/build-pwa.js`, and shared `src/` modules) to match the browser extension's functionality—adding Custom AI (LLM-generated & editable) shaders with hardware-enforced camera blur, BYOK/local LLM configuration & privacy controls, persistent settings & cross-tab sync, portable `.json` profile export/import & reset, microphone processing modes (`passthrough` / `studio` / `mute`), Avatar On/Off camera passthrough standby, and 16:9 output resolution / FPS / `?clean=1` Clean Feed pop-out—while keeping all 3 existing PWA shaders, zero external runtime dependencies, full offline operation, WCAG 2.2 AA accessibility, and existing extension targets untouched.

## Scope

### In Scope

- **Custom AI Shader Tab (`#tab-custom`, `#controls-custom`, `#custom` hash & shortcut `4`)**: Keep the existing 3 shaders (`Sonic Horizon`, `Singularity`, `Voice Orb`) and add a 4th **Custom** tab with an avatar description textarea (`0/500`), 4 starter preset chips (`STARTER_AVATAR_PROMPTS` from `src/llm/shader-prompt.js`), **Generate Avatar** / **Cancel** / **Revert** controls, automatic static validation (`src/shaders/custom-shader-validator.js`) plus up to 2 automatic WebGL2 compile-error repair retries, collapsible **View / Edit GLSL** editor (**Apply GLSL** / **Reset Starter**), and per-shader **Sound** (`data-audio-toggle="custom"`) and **Camera** (`data-camera-toggle="custom"`) toggles.
- **Custom Shader GPU & Safety Pipeline in `index.html`**: Compile `programs.custom` (seeded with `DEFAULT_CUSTOM_FRAGMENT_SHADER`) and `programs.cameraPrep` (`CAMERA_PREP_FRAGMENT_SHADER` rendering into a `TEXTURE3` offscreen target via `createShaderLayerTarget`) so custom shaders declaring `u_cameraTex` receive pre-aligned, mirrored, hardware privacy-blurred camera pixels and skip redundant post-compositing; bind all 15 `CUSTOM_SHADER_UNIFORMS`; call `clearCameraTexture(gl, cameraTex)` when camera turns off or is opted out so stale pixels never linger in VRAM; handle `webglcontextlost` with safe fallback to **Voice Orb**.
- **BYOK / Local LLM Setup & Privacy Panel (`#llm-setup-panel` dialog or collapsible section in `index.html`)**: Replicate `extension/options.html`'s LLM & Privacy UI inside the PWA—provider selector (`Google Gemini API`, `OpenAI`, `Anthropic Claude`, `OpenAI-Compatible / Ollama / Proxy` from `LLM_PROVIDERS`), Endpoint URL, Model, API Key (`type="password"`, `autocomplete="off"`), **Save**, **Test Connection** (`testLlmConnection`), **Clear API Key**, smart default swapping on provider change, HTTPS / `http://localhost` / `http://127.0.0.1` validation (`resolveLlmEndpoint`), offline & CORS guidance (including `OLLAMA_ORIGINS` note for local Ollama), and the Privacy & Security Guarantee summary.
- **Persistent Local Storage & Cross-Tab Sync (`src/pwa-storage.js`)**: New dependency-injected storage module using `localStorage` with extension-compatible keys (`shaderAvatarSettings`, `shaderAvatarCustomShader`, `shaderAvatarLlmConfig`) plus `shaderAvatarPwaExtras` (for `horizon` controls, per-shader sound/camera toggles, `shortcutsEnabled`, output resolution/FPS), 250ms trailing debounce on slider drags, immediate saves on toggles/selects, monotonic `_updatedAt` reconciliation, and `window.addEventListener("storage", ...)` cross-tab synchronization.
- **Portable Avatar Profile Controls**: **Export JSON** (`shader-avatar-profile.json` via `serializeAvatarSettings`, including validated `customGlsl` and strictly excluding `apiKey`), **Import JSON** (file picker validated via `parseAvatarSettings` + live WebGL2 compile check for `customGlsl`), and **Reset Defaults** (with confirmation), maintaining 100% round-trip compatibility with extension-exported `.json` profiles.
- **Microphone Processing Modes (`#audio-mode`)**: Add **Clean Passthrough** (`passthrough`), **Studio Voice** (`studio` high-pass + gentle compression via `createAvatarAudioPipeline`), and **Mute (Standby)** (`mute` silencing audio and dimming Voice Orb), plus contextual `#audio-hint` messaging matching the extension popup.
- **Avatar On / Off (Camera Passthrough Standby)**: Add `#avatar-enabled-btn` (`aria-pressed="true"`) distinct from **Pause**: when Off, render raw unblurred camera passthrough (via `CAMERA_PREP_FRAGMENT_SHADER`) if the camera is live, or dark standby (`#0a0d12`) if the camera is off.
- **Output Resolution, Frame Rate Cap & Clean Feed (`?clean=1`)**: Add output preset controls (`Auto (4:3)` default `800×600` preserving existing layout/tests, plus `720p` `1280×720`, `480p` `854×480`, `360p` `640×360`) and FPS cap (`Auto`, `24`, `30`, `60`), plus a **Clean Feed** pop-out button opening `./index.html?clean=1` (borderless canvas-only stage for OBS Virtual Camera or screen sharing, live-synced via `storage` events).
- **PWA Manifest, Service Worker & Build Audit Updates**: Add `#custom` shortcut to `manifest.webmanifest`; update `sw.js` `PRECACHE_ASSETS` with all newly imported `src/` modules; update `scripts/build-pwa.js` (`auditPwa`) to verify the `#custom` shortcut and full transitive module graph; re-stamp `CACHE_VERSION` and stage `dist/pwa/`.
- **Automated Deno Tests & Docs**: New unit test suites (`tests/pwa-storage.test.js`, `tests/pwa-custom-controller.test.js`), updates to `tests/accessibility.test.js`, `tests/shader-contract.test.js`, and `tests/pwa-package.test.js`, and documentation updates (`INSTALL.md`, `README.md`, `PRODUCT_VISION.md`).

### Out of Scope

- **Third-Party Tab WebRTC Interception**: Injecting `page-bridge.js` into external origins (Google Meet, Zoom Web, Teams, Discord, Slack, Jitsi), overriding `navigator.mediaDevices.getUserMedia` / `enumerateDevices` in other tabs, `Call Mode` (`Replace Default Camera` / `Virtual Device Only`), `Grant Call Site Access`, toolbar badge, and active-tab bridge status queries. Browser security sandboxes strictly prohibit web apps/PWAs from modifying other origins; the PWA's `?clean=1` Clean Feed (for OBS Virtual Camera / window share) serves as the standalone equivalent, and the Setup & Privacy section will note the browser extension for direct in-tab WebRTC injection.
- **OS-Level Native Virtual Camera Drivers**: Tier 3 macOS `CMIOExtension` / `v4l2loopback` integrations remain separate from the web PWA.
- **Cloud Sync / Backend Proxy**: No server-side LLM proxy, user accounts, or remote settings sync (all storage and rendering remain 100% client-side; no npm/bundler dependencies).
- **Extension Target Modifications**: No changes to `extension/`, `src/extension/`, `scripts/build-extension.js`, `dist/cws/`, `dist/firefox/`, or `safari/`.

---

## Feature Parity Matrix

| Feature | Browser Extension | Current PWA | Planned PWA |
| --- | --- | --- | --- |
| Built-in Shaders | Voice Orb, Singularity | Sonic Horizon, Singularity, Voice Orb | Sonic Horizon, Singularity, Voice Orb + Custom |
| Custom AI Generation & Repair | Prompt (`0/500`), 4 presets, auto repair (up to 2 retries), Cancel, Revert | Not available | Direct in-browser generation, `INVALID_GLSL` + up to 2 compile-error retries, Cancel, Revert |
| Manual GLSL Editor | Collapsible editor, Apply GLSL, Reset Starter | Not available | Collapsible editor, Apply GLSL, Reset Starter |
| Custom Shader Camera Prep & Blur | Hardware-enforced blur via `CAMERA_PREP_FRAGMENT_SHADER` (`TEXTURE3`), `clearCameraTexture` | Post-composite only (3 built-in shaders) | Hardware-enforced blur via `CAMERA_PREP_FRAGMENT_SHADER` (`TEXTURE3`), `clearCameraTexture` |
| LLM Setup & Privacy | `options.html` (4 providers, endpoint/model/key, Test, Clear, Privacy summary) | Not available | In-app Setup & Privacy panel (4 providers, endpoint/model/key, Test, Clear, CORS/offline guidance, Privacy summary) |
| Persistence & Sync | `storage.sync` / `storage.local` + `storage.onChanged` | None (resets on reload) | `localStorage` with monotonic `_updatedAt`, 250ms debounce, cross-tab `storage` event sync |
| Portable JSON Profiles | Export/Import `.json` (with validated `customGlsl`, no `apiKey`), Reset Defaults | Not available | Export/Import `.json` (extension-compatible, no `apiKey`), Reset Defaults |
| Mic Processing Modes | Clean Passthrough, Studio Voice, Mute (Standby) + hints | Raw mic / tab audio only | Clean Passthrough, Studio Voice, Mute (Standby) + `#audio-hint` (preserving Device / Tab capture) |
| Avatar On / Off Passthrough | Raw camera passthrough or dark standby | Pause only | `#avatar-enabled-btn` (raw camera passthrough or dark standby), distinct from Pause |
| Output Resolution / FPS & Clean Feed | `720p` / `480p` / `360p`, `24` / `30` / `60` FPS | Fixed `800×600` (4:3), display refresh | `Auto (4:3)`, `720p`/`480p`/`360p` (16:9), `Auto`/`24`/`30`/`60` FPS, `?clean=1` borderless Clean Feed |
| In-Tab WebRTC Injection | `page-bridge.js` (`Replace` / `Virtual Device Only`), site access, tab status | N/A | **Out of Scope** (browser sandbox restriction; use `?clean=1` with OBS/screen share or install extension) |

---

## Architecture & Key Technical Decisions

### 1. New Dependency-Injected Modules (`src/pwa-storage.js` and `src/pwa-custom-controller.js`)

Follow the repository's existing factory/DI conventions (and omit file header comments per Luke's Coding Harness) rather than placing untestable business logic inline inside `index.html` or importing `src/extension/webext-api.js` (keeping extension-only code out of `dist/pwa/`).

- `src/pwa-storage.js`: exports `createPwaStorage(options)` accepting `{ storage, eventTarget, setTimeoutFn, clearTimeoutFn }`, encapsulating read/write/debounce/sync/export/import.
- `src/pwa-custom-controller.js`: exports `createPwaCustomController(options)` accepting `{ storage, generateShaderFn, testConnectionFn, compileShaderFn, getActiveCustomGlsl, isOnline, ... }`, encapsulating the Custom AI lifecycle and LLM test flow.

### 2. Direct In-Browser LLM Orchestration (No MV3 Background Worker)

Without a Manifest V3 background service worker, `src/pwa-custom-controller.js` invokes `generateShader()` and `testLlmConnection()` from `src/llm/shader-llm-client.js` directly using `AbortController`, mirroring `extension/background.js` + `src/extension/popup-controller.js`:

- **Pre-compile repair**: When `generateShader()` returns `code === "INVALID_GLSL"` with `rawGlsl`, run an automatic repair call before attempting WebGL2 compilation.
- **WebGL2 compile-error repair**: When compiling/linking a candidate shader fails, run up to **2 automatic repair retries**, passing the `gl.getShaderInfoLog()` / link error back to the LLM.
- **Atomic promotion & rollback**: Store the previous working shader in `previousGlsl` for **Revert**. On cancellation or hard failure after retries, restore the last working shader program without disrupting the canvas.
- **Offline & CORS handling**: Check `navigator.onLine === false` for non-localhost endpoints so offline remote requests fail fast with a clear message—while still permitting `http://localhost` / `http://127.0.0.1` (e.g., local Ollama) offline. When `fetch` fails with a network/CORS error, surface actionable CORS / `OLLAMA_ORIGINS` troubleshooting guidance.

### 3. Storage Schema & Extension Profile Compatibility (`src/pwa-storage.js`)

- Reuse the exact storage key names (`shaderAvatarSettings`, `shaderAvatarCustomShader`, `shaderAvatarLlmConfig`) and `sanitizeAvatarSettings` / `serializeAvatarSettings` / `parseAvatarSettings` from `src/avatar-settings.js` so `.json` profiles move seamlessly between the browser extension and the PWA.
- Store PWA-specific state (`horizon` params, per-shader `sound`/`camera` toggles, `shortcutsEnabled`, `outputResolution`, `outputFps`) under `shaderAvatarPwaExtras` (and optionally include a non-breaking `pwa` block on export that the extension's `sanitizeAvatarSettings` safely ignores).
- Use a **250ms trailing debounce** for slider drags and immediate persistence for toggles, selects, shader switches, and profile actions.
- Track monotonic `_updatedAt` timestamps so stale echoes are ignored.
- Never include `apiKey` in exported JSON files, URLs, or console logs.
- Tolerate unavailable `localStorage` (private browsing / restricted storage) and `QuotaExceededError` gracefully without throwing.
- Subscribe to `window.addEventListener("storage", ...)` to synchronize changes live across tabs/windows (powering the `?clean=1` Clean Feed).

### 4. Custom Shader Rendering, Privacy Blur & GPU Safety in `index.html`

- Keep `index.html`'s direct WebGL2 render loop (preserving `tests/shader-contract.test.js`'s `getUniformLocation(programs.<name>, ...)` assertions) and add `programs.custom`, `programs.cameraPrep` (`CAMERA_PREP_FRAGMENT_SHADER`), and `cameraInputTarget` (`createShaderLayerTarget` on `TEXTURE3`).
- Mirror `src/avatar-engine.js` exactly:
  - `customHandlesCamera = activeShader === "custom" && uCustom.cameraTex !== null`.
  - When `customHandlesCamera` and the camera is active, unbind `TEXTURE3` before rendering into its FBO attachment to avoid WebGL feedback loops, run `programs.cameraPrep` into `cameraInputTarget` (hardware-enforcing `cameraBlur` and `cameraMirror` before the custom shader samples `u_cameraTex` on unit `3`), and skip the redundant post-composite pass.
  - When the camera is disabled or opted out, call `clearCameraTexture(gl, cameraTex)` so stale camera pixels never remain in VRAM.
- Add an atomic `setCustomShader(glslSource)` helper inside the module script that validates (`validateCustomGlsl`), compiles, links, swaps `programs.custom` and `uCustom` (binding all 15 `CUSTOM_SHADER_UNIFORMS`), and deletes the previous WebGL program only on success.
- Listen for `webglcontextlost` on `#glcanvas` (`e.preventDefault()`) and fall back safely to `voice` with a user-visible error notice.

### 5. Audio Modes (`passthrough` / `studio` / `mute`) & `createAvatarAudioPipeline`

- Keep the existing **Mic / Input** and **Device / Tab** (`getDisplayMedia`) buttons in `#audio-bar`, and add `#audio-mode` (`Clean Passthrough`, `Studio Voice`, `Mute (Standby)`) plus `#audio-hint`.
- Route live microphone capture through `createAvatarAudioPipeline` (reusing its `passthrough`, `studio` high-pass + compressor, and `mute` standby DSP modes) while retaining **Device / Tab** capture via `createAudioCaptureController`.
- When `audioMode === "mute"`, report silent/null samples to the shader analyzer so **Voice Orb** dims smoothly to standby, and display `#audio-hint` explaining that audio is muted/standby. Also show a hint when live audio is connected while the active shader's **Sound** toggle is off.

### 6. Avatar On/Off, Output Quality & `?clean=1` Clean Feed

- **`#avatar-enabled-btn` (`Avatar On` / `Avatar Off`, `aria-pressed`)**: Distinct from **Pause**. When Off, bypass shader rendering and draw raw unblurred camera passthrough (`programs.cameraPrep` with `blur: 0, mirror: 0`) if the camera is active, or clear to dark standby (`#0a0d12`) if the camera is off.
- **Output controls**:
  - Resolution (`auto` 4:3 default `800×600`, `720p` `1280×720`, `480p` `854×480`, `360p` `640×360`): updates `.canvas-frame` aspect ratio (`4 / 3` vs `16 / 9`) and backing canvas dimensions (resizing `shaderLayerTarget` and `cameraInputTarget`).
  - Frame rate cap (`0` = display refresh / Auto, `24`, `30`, `60`): gates frame draw cadence inside `render(now)`.
- **Clean Feed (`?clean=1`)**: Pop-out button opens `./index.html?clean=1` in a new window/tab. When `?clean=1` is present, apply `body.clean-feed` CSS hiding `<header>`, control bars, shader panels, and `<footer>` so `#canvas-frame` fills `100vw × 100vh` borderlessly, subscribing to `pwaStorage.subscribe(...)` for live updates from the main PWA control window.

### 7. Preserving Existing Test Contracts, Offline Precaching & WCAG 2.2 AA

- Maintain **exactly one** `<script type="module">` block in `index.html` (required by `tests/accessibility.test.js`, `tests/shader-contract.test.js`, and `auditPwa()`).
- Keep `#audio-bar` and `#camera-bar` positioned before all `#controls-*` panels, and declare `#controls-custom` as `<div id="controls-custom" ...>` before `footer.hint` with `data-audio-toggle="custom"` and `data-camera-toggle="custom"`.
- Every new `<input>`, `<select>`, and `<textarea>` must have an `id` and associated `<label for="...">` (using `.sr-only` where visually redundant, e.g., `#import-file`, `#custom-glsl-editor`).
- Update `sw.js` `PRECACHE_ASSETS` with every newly imported direct and transitive module:
  - `./src/avatar-settings.js`
  - `./src/avatar-audio-pipeline.js`
  - `./src/shaders/custom-shader-validator.js`
  - `./src/llm/shader-prompt.js`
  - `./src/llm/shader-llm-client.js`
  - `./src/pwa-storage.js`
  - `./src/pwa-custom-controller.js`
  (Note: `sw.js` already ignores non-`GET` and cross-origin requests, so LLM `POST` calls pass straight through unaffected.)
- Keep all new UI components compliant with WCAG 2.2 AA (`:focus-visible` outlines, `@media (forced-colors: active)`, polite `aria-live` status updates, fluid layout with `max-width: 800px`, no fixed `width: 800px;`).

---

## Ordered Implementation Steps

1. **Create `src/pwa-storage.js`**
   - Implement `createPwaStorage(options)` with `localStorage` persistence for `shaderAvatarSettings`, `shaderAvatarCustomShader`, `shaderAvatarLlmConfig`, and `shaderAvatarPwaExtras`.
   - Include monotonic `_updatedAt` reconciliation, 250ms trailing debounce, immediate flush, `clearLlmApiKey()`, JSON export/import helpers (reusing `serializeAvatarSettings` / `parseAvatarSettings` and stripping `apiKey`), private-mode/quota error resilience, and `storage` event cross-tab subscription.
2. **Create `src/pwa-custom-controller.js`**
   - Implement `createPwaCustomController(options)` with direct in-browser Custom AI generation via `generateShader()`, `INVALID_GLSL` pre-compile repair, up to 2 WebGL2 compile-error repair retries, `AbortController` cancellation (including cancelling prior in-flight runs on concurrent clicks), atomic promotion with `previousGlsl` **Revert**, manual **Apply GLSL** / **Reset Starter**, `testLlmConnection()`, and offline/CORS error normalization.
3. **Update `index.html` markup & styles**
   - Add `#tab-custom` (updating single-key shortcuts hint to `1–4, F, P`) and `<div id="controls-custom" ...>` (prompt textarea + `0/500` counter, 4 starter chips, **Generate Avatar** / **Cancel** / **Revert**, status line, LLM setup CTA, collapsible **View / Edit GLSL** editor, **Sound** and **Camera** checkboxes, **Reset View**).
   - Add `#audio-mode` (`Clean Passthrough`, `Studio Voice`, `Mute (Standby)`) and `#audio-hint` to `#audio-bar`.
   - Add `#avatar-enabled-btn` (`Avatar On` / `Avatar Off`, `aria-pressed="true"`) to `<header> .meta`.
   - Add compact **Output & Profile** bar (Resolution, FPS, **Clean Feed** pop-out, **Export JSON**, **Import JSON** + `.sr-only` `#import-file`, **Reset Defaults**, **Setup & Privacy** toggle).
   - Add collapsible / `<dialog>` **LLM Setup & Privacy** panel mirroring `extension/options.html` (provider, endpoint, model, password API key, **Save**, **Test Connection**, **Clear API Key**, CORS/offline guidance, Privacy & Security Guarantee, and note about the browser extension for in-tab WebRTC calls).
   - Add `body.clean-feed` CSS rules and `@media (forced-colors: active)` styles for all new controls.
4. **Wire WebGL2 custom pipeline, storage, audio modes, and Clean Feed inside `index.html`'s single `<script type="module">`**
   - Compile `programs.custom` and `programs.cameraPrep`, allocate `cameraInputTarget` (`TEXTURE3`), bind all 15 `CUSTOM_SHADER_UNIFORMS`, and implement atomic `setCustomShader(glslSource)`.
   - Add `clearCameraTexture(gl, cameraTex)` calls when camera is off/opted out, `webglcontextlost` fallback to `voice`, and the `Avatar On/Off` raw camera passthrough / dark standby render branch.
   - Add resolution preset sizing (`4:3` auto vs `16:9` `720p`/`480p`/`360p`) and FPS cap gating inside `render(now)`.
   - Integrate `createAvatarAudioPipeline` for microphone processing modes while keeping **Device / Tab** capture working.
   - Hydrate state from `pwaStorage`, bind debounced/immediate saves, cross-tab `storage` sync, portable JSON export/import/reset, `pwaCustomController` actions, shortcut `4`, and `#custom` hash handling.
   - Initialize `?clean=1` Clean Feed mode (`body.clean-feed` + live `pwaStorage.subscribe(...)`).
5. **Update `manifest.webmanifest`, `sw.js`, and `scripts/build-pwa.js`**
   - Add the **Custom AI** (`./index.html#custom`) shortcut entry to `manifest.webmanifest`.
   - Add all newly imported `src/` modules (direct and transitive) to `sw.js` `PRECACHE_ASSETS`.
   - Update `requiredHashes` in `auditPwa()` inside `scripts/build-pwa.js` to include `#custom`.
6. **Run the PWA build script**
   - Execute `./build-pwa.sh` (or `deno run --allow-read --allow-write scripts/build-pwa.js`) to re-stamp `sw.js` `CACHE_VERSION`, verify `auditPwa()` passes, and stage the updated `dist/pwa/` bundle.
7. **Write & update Deno unit, contract, and accessibility tests (happy & sad paths)**
   - Create `tests/pwa-storage.test.js` and `tests/pwa-custom-controller.test.js`.
   - Update `tests/accessibility.test.js`, `tests/shader-contract.test.js`, and `tests/pwa-package.test.js`.
   - Leave test execution to Luke to run manually with `deno test --allow-read`.
8. **Update documentation**
   - Update `README.md`, `INSTALL.md`, and `PRODUCT_VISION.md` to reflect the 4-shader PWA (Custom AI, BYOK/local LLM CORS & offline caveats, persistent/portable profiles, audio modes, Avatar On/Off passthrough, and `?clean=1` Clean Feed).

---

## Files / Areas Likely to Be Touched

- **New files**:
  - `src/pwa-storage.js`
  - `src/pwa-custom-controller.js`
  - `tests/pwa-storage.test.js`
  - `tests/pwa-custom-controller.test.js`
- **Modified files**:
  - `index.html`
  - `manifest.webmanifest`
  - `sw.js`
  - `scripts/build-pwa.js`
  - `tests/accessibility.test.js`
  - `tests/shader-contract.test.js`
  - `tests/pwa-package.test.js`
  - `README.md`
  - `INSTALL.md`
  - `PRODUCT_VISION.md`
- **Generated (gitignored) artifacts**:
  - `dist/pwa/*`, `dist/pwa/release-manifest.json`

---

## Edge Cases & Pitfalls to Watch

- **Browser CORS restrictions**: Unlike MV3 extensions (which use `optional_host_permissions`), standalone PWAs are subject to browser CORS rules. Gemini, OpenAI, and Anthropic (with `anthropic-dangerous-direct-browser-access`) support direct browser requests; local Ollama requires configuring `OLLAMA_ORIGINS` to allow the PWA origin.
- **Offline LLM behavior**: Remote LLM endpoints must fail cleanly when `navigator.onLine === false`, while `http://localhost` / `http://127.0.0.1` endpoints remain allowed offline. Previously saved Custom GLSL shaders must continue rendering 100% offline.
- **Credential & storage safety**: Never leak `apiKey` into exported `.json` files, URLs, or console logs. Handle private-browsing / `QuotaExceededError` / malformed `localStorage` JSON gracefully without crashing startup.
- **Single `<script type="module">` invariant & panel-slicing regexes**: Keep all module JS inside the single existing `<script type="module">` block, and declare `#controls-custom` as `<div id="controls-custom"...>` before `footer.hint` so existing tests in `tests/accessibility.test.js` and `tests/shader-contract.test.js` continue to parse cleanly.
- **Hardware privacy blur & feedback-loop prevention**: Unbind `TEXTURE3` before rendering into `cameraInputTarget.fbo` to avoid WebGL feedback loops, and call `clearCameraTexture(gl, cameraTex)` whenever the camera is turned off or opted out.
- **GPU recovery**: Handle `webglcontextlost` with `preventDefault()` and automatic fallback to **Voice Orb** so a pathological user/LLM shader cannot permanently break the app.
- **Shortcut collisions**: Keep single-key shortcuts (`1`–`4`, `F`, `P`) disabled while focus is inside `<input>`, `<select>`, or `<textarea>`, and continue honoring `#shortcuts-toggle`.
- **Precache drift**: Every direct and transitive ES module imported by `index.html` must be listed in `sw.js` `PRECACHE_ASSETS` (enforced by `auditPwa()`).
- **No file header comments**: Omit file header comments on all newly created files per Luke's Coding Harness.

---

## Verification

### Automated Deno Tests (for Luke to run manually with `deno test --allow-read`)

- **`tests/pwa-storage.test.js`**:
  - Happy paths: load/save round-trip across settings, custom shader record, LLM config, and PWA extras; 250ms trailing debounce coalesces rapid writes; monotonic `_updatedAt` reconciliation ignores stale updates; `apiKey` excluded from exported JSON; round-trip import of extension-exported `.json` profiles; cross-tab `storage` event sync invokes subscribers.
  - Sad paths: unavailable `localStorage` / `QuotaExceededError` fail safely without throwing; malformed JSON falls back to defaults; invalid `customGlsl` or empty import payload returns explicit error.
- **`tests/pwa-custom-controller.test.js`**:
  - Happy paths: successful generation & atomic promote saving `previousGlsl`; `INVALID_GLSL` pre-compile repair succeeds; 1-retry and 2-retry WebGL compile-error repairs succeed; **Cancel** aborts mid-flight via `AbortController`; **Revert** restores `previousGlsl`; manual **Apply GLSL** and **Reset Starter** work; offline `http://localhost` endpoint is allowed; `testLlmConnection` success path.
  - Sad paths: hard failure after 2 compile-error retries rolls back to the prior working shader; concurrent generate clicks cancel the previous request; offline remote endpoint returns an actionable offline error; CORS/network errors surface `OLLAMA_ORIGINS` / CORS guidance; `testLlmConnection` surfaces auth failures cleanly.
- **`tests/accessibility.test.js`**:
  - Verify all 4 shader tabs (`horizon`, `singularity`, `voice`, `custom`) and tabpanels, every `<input>` / `<select>` / `<textarea>` has an associated label, `#avatar-enabled-btn`, `#audio-mode`, and LLM Setup controls expose accessible names/roles, and WCAG reflow / contrast / `forced-colors` rules remain intact.
- **`tests/shader-contract.test.js`**:
  - Verify `programs.custom`, `programs.cameraPrep`, all 15 `CUSTOM_SHADER_UNIFORMS`, `clearCameraTexture`, `webglcontextlost`, `data-audio-toggle="custom"`, and `data-camera-toggle="custom"`.
- **`tests/pwa-package.test.js`**:
  - Verify `#custom` shortcut in `manifest.webmanifest`, full expanded transitive module graph precached in `sw.js`, and `dist/pwa/release-manifest.json` SHA-256 checksums.

### Build Check

```bash
./build-pwa.sh        # or: deno run --allow-read --allow-write scripts/build-pwa.js
```

Confirm zero audit errors and that all new `src/` modules are staged into `dist/pwa/`.

### Manual Browser & Offline Checks

1. Run `./build-pwa.sh --serve` and open `http://localhost:8123/`.
2. Open **Setup & Privacy**, configure an LLM provider, click **Test Connection**, switch to **Custom**, pick a starter chip, click **Generate Avatar**, test **Cancel** and **Revert**, and test **View / Edit GLSL** (**Apply GLSL** with both valid GLSL and intentionally broken GLSL to confirm safe rollback).
3. Reload the page and confirm all settings, active shader, custom GLSL, and LLM configuration persist; verify **Clear API Key** removes the stored key.
4. Click **Export JSON** and confirm `apiKey` is absent from the downloaded file; click **Reset Defaults**, then **Import JSON** (and verify importing a `.json` file exported from the browser extension).
5. Test **Mic Mode** (`Clean Passthrough`, `Studio Voice`, `Mute (Standby)` dimming **Voice Orb** with `#audio-hint`) and **Avatar On / Off** (raw camera passthrough when camera is on, dark standby when camera is off).
6. Select **720p (16:9)** + **30 FPS** and open **Clean Feed** (`?clean=1`) in a second window; verify changing shaders and sliders in the main window updates the Clean Feed live.
7. Stop the server (offline mode), relaunch the installed PWA, and confirm all 4 shaders (including the saved Custom GLSL shader), camera/mic, and profile export/import work offline while remote LLM generation shows a clear offline message.
