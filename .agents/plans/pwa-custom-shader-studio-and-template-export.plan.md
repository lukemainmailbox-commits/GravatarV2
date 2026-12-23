# Port Extension Custom Shader UI & JSON Export/Import to PWA Plan

## Goal

Port the existing **Custom** shader tab (`extension/popup.html`), LLM setup form (`extension/options.html`), and portable profile **Export JSON / Import JSON** (`shader-avatar-profile.json`) from the browser extension UI into the PWA live demo (`index.html`) using the cleanest shared-module refactor—adding zero new features—while preserving offline PWA caching, subpath-safe GitHub Pages portability, WCAG 2.2 AA accessibility, and zero regressions to existing extension builds and tests.

## Scope

### In Scope

- **Reuse `createAvatarEngine()` (`src/avatar-engine.js`) in `index.html`**:
  - Replace `index.html`'s duplicated inline WebGL2 setup and render loop (~350 lines) with `createAvatarEngine()` from `./src/avatar-engine.js` (`autoSizeCanvas: false`, `fps: 60`, `onContextLost` fallback to **Voice Orb**).
  - Delivers 1:1 parity for all 4 shaders (`horizon`, `singularity`, `voice`, `custom`), atomic `setCustomShader()` / `getCustomShader()`, `CAMERA_PREP_FRAGMENT_SHADER` (`TEXTURE3`) hardware-enforced Privacy Blur, `clearCameraTexture()`, `DEFAULT_CUSTOM_CAMERA` orbit/zoom/reset, and `webglcontextlost` recovery without duplicating WebGL2 code.
  - Retain `./src/audio-analysis.js` (`AUDIO_TEX_WIDTH`, `packAudioTextureData`) in `index.html` to draw `#audio-meter` (matching `src/extension/popup-controller.js` and preserving `tests/pwa-package.test.js`).
- **Extract shared Custom Shader panel & LLM form controller (`src/custom-shader-panel.js`)**:
  - Extract the existing Custom tab UI, compile, 2-retry GPU compile-error repair, cancel, revert, apply, and reset logic currently in `src/extension/popup-controller.js` (plus the 1-retry `INVALID_GLSL` static-validation repair from `extension/background.js`) and the existing LLM setup form helper (`Provider`, `Endpoint URL`, `Model`, `API Key`, provider default switching, `Test Connection`, `Clear API Key`) from `extension/options.js` into one shared dependency-injected module `src/custom-shader-panel.js` exporting `createCustomShaderPanel()`, `bindLlmConfigForm()`, `deriveTitleFromPrompt()`, and `isLlmConfigured()`.
  - **Extension (`src/extension/popup-controller.js` & `extension/options.js`)**: Delegate `#panel-custom` to `createCustomShaderPanel()` (keeping its existing `sendRuntimeMessage` + `webext-api.js` storage adapter and `Configure LLM in Setup` button) and delegate `#llm-setup` provider/placeholder/form handling in `extension/options.js` to `bindLlmConfigForm()`. Sync `src/custom-shader-panel.js` → `extension/lib/custom-shader-panel.js` in `scripts/build-extension.js` (`LIB_FILES`) without adding it to `PAGE_BRIDGE_GRAPH`.
  - **PWA (`index.html`)**: Mount the exact same `createCustomShaderPanel()` and `bindLlmConfigForm()` with a lightweight in-page adapter calling `generateShader()` and `testLlmConnection()` directly from `src/llm/shader-llm-client.js` using `AbortController`. Keep LLM API keys strictly in page memory for the current session (never written to `localStorage`, `sessionStorage`, cookies, URLs, or exported JSON; wiped on **Clear API Key** and `pagehide`), noting browser CORS / `OLLAMA_ORIGINS` where applicable.
- **4th Tab (`#tab-custom`, `#controls-custom`) & Portable Profile JSON on `index.html` (1:1 Extension UI Parity)**:
  - Add **Custom** to `#shader-tablist` (`#custom` URL hash, key `4`, updating `#shortcuts-toggle` label to `Single-key shortcuts (1–4, F, P)`).
  - Port the exact controls from `extension/popup.html` `#panel-custom`:
    - **Avatar Description** `<textarea id="custom-prompt" maxlength="500" rows="3">` + `#custom-prompt-count` (`0/500`).
    - The exact 4 starter preset chips (`#custom-presets`: `Neon Fox`, `Aurora Jelly`, `Hologram Owl`, `Solar Crystal`).
    - **Generate Avatar** (`#custom-generate-btn`), **Cancel** (`#custom-cancel-btn`), **Revert** (`#custom-revert-btn`), and `#custom-gen-status` (`role="status" aria-live="polite"`).
    - Collapsible `<details id="custom-llm-details">` ("LLM Setup") porting the exact fields from `extension/options.html` `#llm-setup`: `Provider`, `Endpoint URL`, `Model`, `API Key`, `Test Connection`, `Clear API Key`, `#llm-status` (omitting extension-only `Save & Grant Host Access` since the web page uses session-only memory keys).
    - Collapsible `<details id="custom-glsl-details">` ("View / Edit GLSL") with `#custom-glsl-editor`, **Apply GLSL**, and **Reset Starter**.
    - Per-shader **Sound** (`data-audio-toggle="custom"`), **Camera** (`data-camera-toggle="custom"`), and **Reset View** (`#custom-reset-btn`).
  - Port **Export JSON** / **Import JSON** (`#export-btn`, `#import-btn`, `#import-file`) directly reusing `serializeAvatarSettings(settings, { customGlsl })` and `parseAvatarSettings(text)` from `src/avatar-settings.js` (downloading `shader-avatar-profile.json` with privacy-safe defaults: `camera.enabled: false`, empty `deviceId`s, zero LLM credentials, directly importable into the extension via **Import JSON**).
  - Replace the static `.demo-callout` ("4th Extension Mode: Custom AI...") with a short note linking to `./docs.html#profiles` and `./docs.html#custom-ai` explaining that exported `shader-avatar-profile.json` files import directly into the extension.
- **Stylesheet, Manifest, Service Worker, Build Scripts, Docs & Tests**:
  - `styles/site.css`: Port the existing Custom tab styles from `extension/popup.css` (`.field-group`, `.field-header`, `.preset-chips`, `.chip-btn`, `.glsl-details`, `.code-editor`, `.profile-actions`, `textarea`/`summary` `:focus-visible`, forced-colors, and 400% zoom reflow).
  - `manifest.webmanifest`: Add **Custom** shortcut (`./index.html#custom`) and update description.
  - `sw.js`: Precache the newly imported shared modules (`./src/avatar-engine.js`, `./src/avatar-settings.js`, `./src/shaders/custom-shader-validator.js`, `./src/llm/shader-prompt.js`, `./src/llm/shader-llm-client.js`, `./src/custom-shader-panel.js`).
  - `scripts/build-pwa.js`: Require `#custom` in `auditPwa()` shortcuts.
  - `scripts/build-extension.js`: Add `["src/custom-shader-panel.js", "extension/lib/custom-shader-panel.js"]` to `LIB_FILES` (and re-run `./build-extension.sh` during implementation so `extension/lib/` stays synced).
  - `src/site-config.js`, `docs.html`, `privacy.html`, `README.md`, `PRODUCT_VISION.md`, `.github/workflows/deploy-pages.yml.disabled`: Update copy and docs for the ported Custom tab and JSON export/import on the web demo, disclose session-only web API key handling in `privacy.html`, and add `tests/custom-shader-panel.test.js`, `tests/avatar-engine.test.js`, `tests/avatar-settings.test.js`, `tests/custom-shader-validator.test.js`, `tests/shader-prompt.test.js`, `tests/shader-llm-client.test.js` and `deno check` entries to `deploy-pages.yml.disabled` (keeping `.disabled`).
  - Tests: Add `tests/custom-shader-panel.test.js`; update `tests/shader-contract.test.js`, `tests/accessibility.test.js`, `tests/pwa-package.test.js`, `tests/pwa-service-worker.test.js`, `tests/github-pages.test.js`, `tests/extension-package.test.js`, and `tests/src-jsdoc-contract.test.js` (keeping all existing `tests/popup-controller.test.js` tests green).

### Out of Scope

- **No new non-extension features**:
  - No template wrapper module, custom template title input, or filename slugification.
  - No raw `.frag` GLSL download.
  - No external AI prompt-copy / repair-prompt-copy buttons or clipboard helpers.
  - No uniform contract reference table.
- No changes to browser extension manifests, `extension/background.js` behavior, `PAGE_BRIDGE_GRAPH` (so `extension/page-bridge.js` never bundles LLM or UI code), or browser store packagers (`scripts/build-firefox.js`, `scripts/package-cws.js`, `scripts/build-safari.js`).
- No server-side LLM proxy, user accounts, cloud galleries, external CDN code editors, `localStorage`/`sessionStorage` persistence of API keys, or auto-enabling `.github/workflows/deploy-pages.yml`.

---

## Architecture & Key Technical Decisions

### 1. Single WebGL2 Engine (`src/avatar-engine.js`)

Rather than duplicating `programs.custom`, `programs.cameraPrep`, `TEXTURE3`, `clearCameraTexture()`, and `webglcontextlost` recovery inline inside `index.html`, the landing page deletes its duplicated ~350-line WebGL2 block and delegates directly to `createAvatarEngine(canvas, { autoSizeCanvas: false, fps: 60, onContextLost })`.
- Guarantees exact shader rendering parity across the PWA demo and every browser extension target.
- Hardware-enforces Privacy Blur via `CAMERA_PREP_FRAGMENT_SHADER` into `TEXTURE3` whenever a custom shader declares `u_cameraTex`, skipping redundant post-compositing.
- Calls `clearCameraTexture()` automatically when camera input stops so stale pixels never linger on `TEXTURE1`.
- Falls back cleanly to **Voice Orb** on `webglcontextlost` with an accessible `role="alert"` message.

### 2. Single Custom Shader Panel & LLM Form Module (`src/custom-shader-panel.js`)

Both the extension and the PWA mount the exact same dependency-injected UI logic instead of maintaining two parallel implementations:
- **`createCustomShaderPanel(deps)`**: Manages prompt draft + `0/500` counter, the 4 starter chips, **Generate Avatar** / **Cancel** / **Revert**, atomic compile/swap via `engine.setCustomShader()`, 1-retry static `INVALID_GLSL` repair + 2-retry GPU compile-error repair loop, **View / Edit GLSL** (**Apply GLSL**, **Reset Starter**), and status/error reporting.
  - Extension adapter: delegates `generate`/`repair`/`cancel` to `sendRuntimeMessage` (`extension/background.js`) and persists records via `webext-api.js`.
  - PWA adapter: calls `generateShader()` directly from `src/llm/shader-llm-client.js` with an in-page `AbortController` and in-memory state only.
- **`bindLlmConfigForm(deps)`**: Shared helper for `Provider`, `Endpoint URL`, `Model`, `API Key`, provider default switching/placeholders, `Test Connection`, and `Clear API Key`—reused by both `extension/options.js` and `index.html`.
- **`deriveTitleFromPrompt()` & `isLlmConfigured()`**: Small shared helpers moved out of `src/extension/popup-controller.js`.
- Added to `LIB_FILES` in `scripts/build-extension.js` (never to `PAGE_BRIDGE_GRAPH`).

### 3. Direct Reuse of Portable Profile JSON (`src/avatar-settings.js`)

**Export JSON** and **Import JSON** in `index.html` reuse the exact functions already powering `extension/popup.html` and `extension/options.html`:
- `serializeAvatarSettings(settings, { customGlsl })` outputs `shader-avatar-profile.json`—forcing privacy-safe values on export (`camera.enabled: false`, `camera.deviceId: ""`, `audio.deviceId: ""`, zero LLM credentials) so exported files never leak device IDs or API keys and never auto-open the recipient's webcam on import.
- `parseAvatarSettings(text)` validates JSON structure and `customGlsl` before compiling via `engine.setCustomShader()` and applying the imported settings.
- Exported files import directly into the extension via **Import JSON** (`popup.html` / `options.html#import`) with zero format translation.

### 4. Session-Only Web API Key Privacy Boundary

On `index.html`, LLM API keys live strictly in JS memory for the current tab session:
- Never written to `localStorage`, `sessionStorage`, cookies, URLs, or exported `shader-avatar-profile.json`.
- Cleared immediately on **Clear API Key** and on `pagehide`.
- `sw.js` already ignores `POST` and cross-origin requests, so LLM requests bypass the Service Worker cache automatically.
- Inline status text notes browser CORS / `OLLAMA_ORIGINS` requirements when calling local Ollama or cross-origin endpoints directly from a web page.

### 5. PWA Offline, Subpath Portability & WCAG 2.2 AA Accessibility

- Precache all 6 newly imported shared modules in `sw.js`: `./src/avatar-engine.js`, `./src/avatar-settings.js`, `./src/shaders/custom-shader-validator.js`, `./src/llm/shader-prompt.js`, `./src/llm/shader-llm-client.js`, and `./src/custom-shader-panel.js`.
- Require `./index.html#custom` in `manifest.webmanifest` shortcuts and verify all transitive imports stay `./`-relative in `scripts/build-pwa.js` (`auditPwa()`).
- Every `<input>`, `<select>`, and `<textarea>` has an explicit `<label for="...">`.
- Single-key shortcuts (`1`–`4`, `F`, `P`, `R`) ignore focused `INPUT`, `SELECT`, `TEXTAREA`, and `isContentEditable` elements.
- Preserve `#fde047` `:focus-visible` outlines (extending to `textarea` and `summary`), `max-width: 800px` fluid reflow at 400% zoom, `@media (forced-colors: active)`, `@media (prefers-reduced-motion: reduce)`, `role="status"` / `role="alert"` live regions, and zero `innerHTML` assignments or file header comments.

---

## Ordered Implementation Steps

1. **Create `src/custom-shader-panel.js`**: Extract `createCustomShaderPanel()`, `bindLlmConfigForm()`, `deriveTitleFromPrompt()`, and `isLlmConfigured()` with concise JSDoc and zero file header comments.
2. **Refactor `src/extension/popup-controller.js`, `extension/options.js`, and `scripts/build-extension.js`**: Delegate `#panel-custom` in `popup-controller.js` to `createCustomShaderPanel()`, delegate `#llm-setup` form handling in `options.js` to `bindLlmConfigForm()`, and add `["src/custom-shader-panel.js", "extension/lib/custom-shader-panel.js"]` to `LIB_FILES` in `scripts/build-extension.js` (leaving `PAGE_BRIDGE_GRAPH` untouched).
3. **Update `styles/site.css`**: Port the existing Custom tab styles from `extension/popup.css` (`.field-group`, `.field-header`, `.preset-chips`, `.chip-btn`, `.glsl-details`, `.code-editor`, `.profile-actions`), add `textarea` and `summary` to `:focus-visible`, and preserve forced-colors and 400% zoom reflow.
4. **Refactor `index.html`**: Replace the duplicated inline WebGL2 loop with `createAvatarEngine()` (keeping `./src/audio-analysis.js` for `#audio-meter`), add `#tab-custom` / `#controls-custom` (`#custom` hash, key `4`, `#shortcuts-toggle` label `1–4, F, P`), mount `createCustomShaderPanel()` + `bindLlmConfigForm()` with an in-page session-only `shader-llm-client.js` adapter, wire **Export JSON / Import JSON** using `serializeAvatarSettings()` / `parseAvatarSettings()`, clear keys/abort requests on `pagehide`, and update `.demo-callout`.
5. **Update `manifest.webmanifest`, `sw.js`, and `scripts/build-pwa.js`**: Add the `./index.html#custom` shortcut and updated description in `manifest.webmanifest`; precache the 6 newly imported shared modules in `sw.js`; require `#custom` in `auditPwa()`.
6. **Update `src/site-config.js`, `docs.html`, `privacy.html`, `README.md`, `PRODUCT_VISION.md`, and `.github/workflows/deploy-pages.yml.disabled`**: Document the ported Custom tab and JSON export/import on the web demo, disclose session-only web API key handling in `privacy.html`, update shortcuts (`1–4`), and add new test suites and `deno check` targets to `deploy-pages.yml.disabled` (keeping `.disabled`).
7. **Rebuild synced outputs (during implementation)**: Run `./build-extension.sh` (syncs `extension/lib/custom-shader-panel.js`) and `./build-pwa.sh` (regenerates `CACHE_VERSION`, stages `dist/pwa/`, runs `auditPagesBundle()`).
8. **Write/update Deno test suites**: Add `tests/custom-shader-panel.test.js`; update `tests/shader-contract.test.js`, `tests/accessibility.test.js`, `tests/pwa-package.test.js`, `tests/pwa-service-worker.test.js`, `tests/github-pages.test.js`, `tests/extension-package.test.js`, and `tests/src-jsdoc-contract.test.js` (without running tests automatically per Luke's Coding Harness).

---

## Files & Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `src/custom-shader-panel.js` | Create | Shared dependency-injected Custom tab panel & LLM config form helpers |
| `src/extension/popup-controller.js` | Edit | Delegate `#panel-custom` to `createCustomShaderPanel()` |
| `extension/options.js` | Edit | Delegate `#llm-setup` provider/placeholder/form handling to `bindLlmConfigForm()` |
| `scripts/build-extension.js` | Edit | Add `src/custom-shader-panel.js` → `extension/lib/custom-shader-panel.js` to `LIB_FILES` |
| `styles/site.css` | Edit | Port Custom tab styles from `extension/popup.css`, `textarea`/`summary` `:focus-visible`, forced-colors & reflow |
| `index.html` | Edit | Replace inline WebGL2 loop with `createAvatarEngine()`, add `#tab-custom`/`#controls-custom`, mount shared panel + LLM form, wire Export/Import JSON |
| `manifest.webmanifest` | Edit | Add `./index.html#custom` shortcut and updated description |
| `sw.js` | Edit | Precache `avatar-engine.js`, `avatar-settings.js`, `custom-shader-validator.js`, `shader-prompt.js`, `shader-llm-client.js`, and `custom-shader-panel.js` |
| `scripts/build-pwa.js` | Edit | Require `#custom` shortcut in `auditPwa()` |
| `src/site-config.js` | Edit | Update `AVATAR_MODES` `custom` summary to reflect web demo + extension parity |
| `docs.html` | Edit | Update `#getting-started`, `#avatars`, `#custom-ai`, `#profiles`, and `#shortcuts` (`1–4`) |
| `privacy.html` | Edit | Disclose session-only in-memory API key handling on the web demo (Section 3) |
| `.github/workflows/deploy-pages.yml.disabled` | Edit | Add new test suites and `deno check` targets (keeping `.disabled`) |
| `README.md` | Edit | Document the ported Custom tab & JSON export/import on the web demo |
| `PRODUCT_VISION.md` | Edit | Update Tier 1 PWA scope |
| `tests/custom-shader-panel.test.js` | Create | Unit tests for `createCustomShaderPanel()`, `bindLlmConfigForm()`, `deriveTitleFromPrompt()`, and `isLlmConfigured()` |
| `tests/extension-package.test.js` | Edit | Add `src/custom-shader-panel.js` ↔ `extension/lib/custom-shader-panel.js` sync pair |
| `tests/src-jsdoc-contract.test.js` | Edit | Enforce JSDoc contract on `src/custom-shader-panel.js` |
| `tests/shader-contract.test.js` | Edit | Verify `createAvatarEngine()` reuse and `Custom` tab/panel parity in `index.html` |
| `tests/accessibility.test.js` | Edit | Verify `#tab-custom`/`#controls-custom`, `<textarea>` labels, `textarea`/`summary` `:focus-visible`, and `1–4` shortcuts |
| `tests/pwa-package.test.js` | Edit | Assert `#custom` manifest shortcut and precached shared modules |
| `tests/pwa-service-worker.test.js` | Edit | Verify precaching of the 6 newly imported modules and bypass of `POST`/cross-origin LLM fetches |
| `tests/github-pages.test.js` | Edit | Assert updated test suites and `deno check` entries in `deploy-pages.yml.disabled` |

> Note: During implementation, `./build-extension.sh` and `./build-pwa.sh` regenerate synced `extension/lib/*` and `dist/pwa/*`.

---

## Edge Cases & Pitfalls Addressed

- **Exporting broken editor GLSL**: Export uses the compiled active custom GLSL (from `engine.getCustomShader()`) and runs `serializeAvatarSettings()`, preventing invalid shaders from being exported.
- **Privacy leak on JSON export**: Export forces `camera.enabled: false`, clears `camera.deviceId` and `audio.deviceId`, and never includes or persists LLM API keys in `shader-avatar-profile.json`, `localStorage`, `sessionStorage`, cookies, or URLs.
- **Atomic WebGL2 swap & `webglcontextlost` recovery**: Handled natively by `createAvatarEngine()`—failed compile retains the previous working shader, and GPU context loss falls back to **Voice Orb** with an accessible alert.
- **Hardware-enforced Privacy Blur (`TEXTURE3`)**: Handled natively by `createAvatarEngine()` when a custom shader declares `u_cameraTex`; `clearCameraTexture()` clears `TEXTURE1` when the camera stops.
- **Markdown fences from LLM output**: `validateCustomGlsl()` strips markdown code fences automatically.
- **In-flight generation races & cancellation**: Guard double-clicks on **Generate Avatar**, abort cleanly on **Cancel** / `pagehide` via `AbortController`, preserve the previous working shader after exhausting the 1-retry `INVALID_GLSL` / 2-retry GPU compile-error repair loops, and surface clear CORS / `OLLAMA_ORIGINS` errors.
- **Single-key shortcuts while typing**: `1`–`4`, `F`, `P`, and `R` ignore focused `INPUT`, `SELECT`, `TEXTAREA`, and `isContentEditable` elements.
- **Importing invalid JSON profiles**: `parseAvatarSettings()` rejects empty, malformed, non-object, or invalid-GLSL JSON, and WebGL2 compile failures keep existing state intact with an alert.
- **Extension bundle isolation**: `src/custom-shader-panel.js` is added only to `LIB_FILES`, never to `PAGE_BRIDGE_GRAPH`, so `extension/page-bridge.js` never bundles UI or LLM code.

---

## Verification

### Automated Checks (Run Manually by Luke)

```bash
./build-extension.sh
./build-pwa.sh
./test.sh --check
```

Or separately:

```bash
deno check src/*.js src/shaders/*.js src/llm/*.js src/extension/*.js scripts/*.js
deno test --allow-read
```

### Manual End-to-End Checks

1. Run `./build-pwa.sh --serve --subpath Shader-Avatar-Manager`, open `http://localhost:8123/Shader-Avatar-Manager/#custom`, and verify switching via the **Custom** tab and key `4`.
2. **View / Edit GLSL**: Edit GLSL in `#custom-glsl-editor` → **Apply GLSL** → induce a syntax error and confirm the previous working shader stays active → **Reset Starter** → **Revert**.
3. **Optional LLM Setup**: Expand **LLM Setup**, test provider default switching, **Test Connection** → **Generate Avatar** → verify **Cancel** → confirm API key is absent from `localStorage`, `sessionStorage`, and exported `shader-avatar-profile.json`, and wiped on **Clear API Key** / reload.
4. **Extension round-trip**: Click **Export JSON** on `index.html`, open the extension popup/options (**Import JSON**), import `shader-avatar-profile.json`, and confirm the custom shader compiles, renders, and imports with `camera.enabled: false` by default.
5. **Privacy Blur (`TEXTURE3`) check**: With a custom shader declaring `u_cameraTex`, enable **Camera**, toggle **Blur Camera** on/off, then turn **Camera** off and confirm no stale frame remains.
6. **Offline PWA check**: Wait for **Offline ready**, stop the local server, and verify the **Custom** tab, **View / Edit GLSL**, **Export JSON**, and **Import JSON** all work offline.
7. **Accessibility & 400% zoom reflow**: Verify `320px` viewport reflow with no horizontal scrolling, keyboard-only navigation across `#tab-custom` / `#controls-custom`, `#fde047` focus rings on `textarea` and `summary`, and shortcuts suppressed while typing.
