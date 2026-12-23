# PWA Custom Shader Studio & Template Export Plan

## Goal

Add a client-side **Custom Shader Studio** as a 4th tab (**Custom**) inside the interactive WebGL2 sandbox (`#demo`) on the PWA landing page (`index.html`), enabling visitors to author, AI-generate (via zero-key prompt copy or optional session-only BYOK / local Ollama), live-preview with audio and privacy-blurred camera compositing, import, and export custom GLSL ES 3.00 avatar shaders as extension-compatible `.json` templates (and raw `.frag` GLSL)—while preserving zero external runtime dependencies, subpath-safe GitHub Pages portability, offline PWA caching, WCAG 2.2 AA accessibility, and zero regressions to the browser extension packages.

## Scope

### In Scope

- **4th Interactive Sandbox Tab (`#tab-custom`, `#controls-custom`) on `index.html`**:
  - Adds **Custom** to the WAI-ARIA `tablist` alongside **Sonic Horizon** (`1`), **Singularity** (`2`), and **Voice Orb** (`3`), supporting URL hash `#custom`, single-key shortcut `4` (updating `#shortcuts-toggle` label to `Single-key shortcuts (1–4, F, P)`), orbit/zoom/reset view (`DEFAULT_CUSTOM_CAMERA`: `yaw: 0.0, pitch: 0.12, distance: 3.6`), Pause, Reduce Motion, Fullscreen, shared `#audio-bar`, and shared `#camera-bar`.
  - Full WebGL2 rendering parity with `src/avatar-engine.js`: compiles `programs.custom` (starting with `DEFAULT_CUSTOM_FRAGMENT_SHADER`) and `programs.cameraPrep`, allocates `cameraInputTarget` on `TEXTURE3`, runs hardware-enforced Privacy Blur (`CAMERA_PREP_FRAGMENT_SHADER` → `TEXTURE3`) whenever a custom shader declares `u_cameraTex` (skipping redundant post-compositing), clears `TEXTURE1` via `clearCameraTexture()` when camera stops so stale pixels never linger, and adds `webglcontextlost` recovery falling back to **Voice Orb** with an accessible alert.
  - Per-shader **Sound** (`data-audio-toggle="custom"`) and **Camera** (`data-camera-toggle="custom"`) checkboxes inside `#controls-custom`, matching the 3 built-in tabs.
  - Replaces the static `.demo-callout` ("4th Extension Mode: Custom AI...") with a concise export-to-extension callout linking to `./docs.html#profiles` and `./docs.html#custom-ai`.
- **Three Complementary Custom Shader Creation Workflows (100% Client-Side)**:
  1. **Live GLSL ES 3.00 Editor (Works 100% Offline, Zero API Key)**:
     - Template metadata inputs: **Template Name** (`#custom-title`, max `MAX_CUSTOM_TITLE_LENGTH = 80`) and **Avatar Description** (`#custom-prompt`, max `MAX_CUSTOM_PROMPT_LENGTH = 500` with live `0/500` counter) plus clickable starter prompt chips from `STARTER_AVATAR_PROMPTS` (`Neon Fox`, `Aurora Jelly`, `Hologram Owl`, `Solar Crystal`).
     - Live code editor (`#custom-glsl-editor`) preloaded with `DEFAULT_CUSTOM_FRAGMENT_SHADER`, **Apply GLSL** (`#custom-apply-glsl-btn`, validating via `validateCustomGlsl()` — auto-stripping markdown fences — and atomically compiling/swapping `programs.custom` while retaining the previous working program on failure), **Revert** (`#custom-revert-btn`), **Reset Starter** (`#custom-reset-glsl-btn`), and a collapsible `<details>` uniform contract quick-reference listing `CUSTOM_SHADER_UNIFORMS`.
  2. **Zero-Key External AI Prompt Helper**:
     - **Copy AI Prompt** (`#custom-copy-prompt-btn`): Copies the full GLSL ES 3.00 contract prompt built via `buildGenerationMessages(prompt)` so visitors can generate a shader in any external AI chat (Gemini, ChatGPT, Claude) without entering an API key, then paste the response directly into `#custom-glsl-editor` and click **Apply GLSL**.
     - **Copy Repair Prompt** (`#custom-copy-repair-btn`, surfaced automatically after a static validation or WebGL2 compile error): Copies `buildRepairMessages({ description, brokenGlsl, compilerError })` so zero-key users can repair broken GLSL in one round-trip.
  3. **Optional Direct BYOK / Local Ollama Generation (Session-Only Memory Key)**:
     - Collapsible `<details id="custom-llm-details">` (*Optional: Direct AI Generation (BYOK / Local Ollama)*) reusing `LLM_PROVIDERS`, `sanitizeLlmConfig`, `generateShader`, and `testLlmConnection` from `src/llm/shader-llm-client.js`.
     - Provider selector (`gemini`, `openai`, `anthropic`, `custom`), endpoint URL, model, password API key input (`autocomplete="off"`) with **Clear Key**, **Test Connection**, **Generate Shader**, and **Cancel** (`AbortController`).
     - Automatic **2-retry GPU compile-error repair loop** sending `gl.getShaderInfoLog()` back to the LLM before failing, preserving the previous working shader on error.
     - **Strict Web Privacy Boundary**: API keys stay strictly in page memory for the current tab session (never written to `localStorage`, `sessionStorage`, cookies, URLs, or exported templates; wiped on **Clear Key** and `pagehide`), with clear inline guidance on browser CORS / `OLLAMA_ORIGINS` and HTTPS→`http://localhost` browser constraints.
- **Template Export & Import (`src/shader-template.js`)**:
  - **Export Template (`.json`)** (`#custom-export-template-btn`): Validates and verifies WebGL2 compilation of the current shader before export, then builds an extension-compatible profile JSON via `serializeAvatarSettings()` with `shader: "custom"`, `custom: { title, prompt, updatedAt, audioReactive, cameraEnabled }`, current audio/camera tuning, `camera.enabled: false` (privacy-by-default so importing a shared template never auto-opens the recipient's webcam), `camera.deviceId: ""`, `audio.deviceId: ""`, zero LLM credentials, and validated `customGlsl`. Downloads as a sanitized slug filename (`shader-avatar-template-<slug>.json`, falling back to `shader-avatar-template.json`) with WebKit-safe deferred `URL.revokeObjectURL()`. Directly importable into the browser extension via **Import JSON** (`popup.html` / `options.html#import`).
  - **Download GLSL (`.frag`)** (`#custom-export-glsl-btn`): Secondary export downloading raw validated GLSL ES 3.00 source (`<slug>.frag`).
  - **Import Template (`.json`)** (`#custom-import-template-btn` + `#custom-import-file`): Loads an exported `.json` template via `parseAvatarSettings()`, validates and compiles its `customGlsl`, populates title/prompt/editor/toggles, and activates the **Custom** tab.
- **Dependency-Injected Studio Modules**:
  - `src/shader-template.js`: Pure template builder/parser, filename slugifier, external AI prompt formatter, and WebKit-safe text download helper.
  - `src/custom-shader-studio.js`: Dependency-injected UI/state controller for the **Custom** tab (editor, starter chips, atomic compile/revert, clipboard prompt copy, optional BYOK generation + 2-retry auto-repair + cancellation, export/import, and `pagehide` memory cleanup).
- **Stylesheet, Multi-Page PWA Manifest, Service Worker, Audit & Workflow Sync**:
  - `styles/site.css`: Accessible dark-theme styling for `#controls-custom`, monospace `.code-editor`, `<textarea>` / `<summary>` `:focus-visible` outlines, preset chips, collapsible `<details>` panels, template action bar, 400% reflow, and `@media (forced-colors: active)`.
  - `manifest.webmanifest`: Add **Custom Studio** shortcut (`./index.html#custom`) and update description.
  - `sw.js`: Precache `./src/shader-template.js`, `./src/custom-shader-studio.js`, `./src/avatar-settings.js`, `./src/shaders/custom-shader-validator.js`, `./src/llm/shader-prompt.js`, and `./src/llm/shader-llm-client.js` (keeping cross-origin / `POST` LLM fetches bypassed).
  - `scripts/build-pwa.js`: Update `auditPwa()` to require `#custom` in `manifest.webmanifest` shortcuts and verify all new transitive modules are precached and subpath-safe.
  - `.github/workflows/deploy-pages.yml.disabled`: Add new test suites (`tests/shader-template.test.js`, `tests/custom-shader-studio.test.js`, `tests/avatar-settings.test.js`, `tests/custom-shader-validator.test.js`, `tests/shader-prompt.test.js`, `tests/shader-llm-client.test.js`) and `deno check` entries (preserving `.disabled`).
- **Site Copy & Documentation Sync**:
  - Update `src/site-config.js` (`AVATAR_MODES` entry for `custom`), `docs.html` (`#getting-started`, `#avatars`, `#custom-ai`, `#profiles`, `#shortcuts`), `privacy.html` (Section 3 web studio session-only API key disclosure), `README.md`, and `PRODUCT_VISION.md`.
- **Automated Deno Tests**:
  - New `tests/shader-template.test.js` and `tests/custom-shader-studio.test.js`; updates to `tests/shader-contract.test.js`, `tests/accessibility.test.js` (including `<textarea>` label verification and `#tab-custom` / `#controls-custom`), `tests/pwa-package.test.js`, `tests/pwa-service-worker.test.js`, and `tests/github-pages.test.js`.

### Out of Scope

- Modifying browser extension runtime or packaging files (`extension/`, `src/extension/`, `scripts/build-extension.js`, `scripts/build-firefox.js`, `scripts/package-cws.js`, `scripts/build-safari.js`, `dist/cws/`, `dist/firefox/`, `safari/`).
- Server-side proxy/hosting of LLM keys, user accounts, cloud template galleries, or external CDN code editors (CodeMirror/Monaco).
- Persisting BYOK API keys to `localStorage`/`sessionStorage` or adding `?clean=1` Clean Feed mode (remains separate).
- Activating `.github/workflows/deploy-pages.yml` automatically.

---

## Architecture & Key Technical Decisions

### 1. Extension-Compatible `.json` Template Format (`src/shader-template.js`)

Reuse `serializeAvatarSettings()` and `parseAvatarSettings()` from `src/avatar-settings.js` so templates exported from the website import into the browser extension (**Import JSON**) with zero schema translation:
- Always stamp `shader: "custom"`, `custom: { title, prompt, updatedAt, audioReactive, cameraEnabled }`, current audio/camera tuning, and validated `customGlsl`.
- Force privacy-safe defaults on export: `camera.enabled: false`, `camera.deviceId: ""`, `audio.deviceId: ""`, and zero LLM credentials (so importing a shared template never auto-opens the recipient's webcam or leaks sender device IDs/keys).
- Validate and verify WebGL2 compilation of the current shader source before allowing export so users never export broken templates.
- Generate safe, deterministic filenames via slugification (`shader-avatar-template-<slug>.json`, falling back to `shader-avatar-template.json`, and `<slug>.frag` for raw GLSL) with WebKit-safe deferred `URL.revokeObjectURL()`.

### 2. Modular Controller Architecture (`src/custom-shader-studio.js`)

Keep `index.html`'s single `<script type="module">` lean and preserve existing `programs.horizon`, `programs.singularity`, `programs.voice`, and `programs.composite` contracts checked by `tests/shader-contract.test.js`, while isolating editor state, starter chips, atomic compile/revert, clipboard prompt copy, optional BYOK/Ollama generation with 2-retry GPU compile-error repair, cancellation, and template export/import in a dependency-injected, Deno-testable controller module.

### 3. 1:1 WebGL2 Custom Shader & Hardware Privacy Blur Parity

Add `programs.custom`, `programs.cameraPrep`, `TEXTURE3` (`cameraInputTarget`), `clearCameraTexture()`, and `webglcontextlost` fallback to **Voice Orb** in `index.html`, matching `src/avatar-engine.js`:
- Whenever a custom shader declares `u_cameraTex`, run `CAMERA_PREP_FRAGMENT_SHADER` into `TEXTURE3` first so **Privacy Blur** is hardware-enforced before custom shader code samples camera pixels, and skip redundant post-compositing.
- Call `clearCameraTexture()` when camera capture stops so stale webcam frames never persist on `TEXTURE1`.
- On `webglcontextlost`, prevent default, switch safely to **Voice Orb**, and surface an accessible `role="alert"` message.

### 4. Dual Zero-Key + Optional BYOK AI Creation

Support both privacy-first zero-key workflows and direct in-browser generation:
- **Zero-Key Workflow**: **Copy AI Prompt** (`buildGenerationMessages(prompt)`) and **Copy Repair Prompt** (`buildRepairMessages(...)`) work completely offline or alongside any external AI chat (Gemini, ChatGPT, Claude). Pasted markdown code fences are stripped automatically by `validateCustomGlsl()`.
- **Optional BYOK / Local Ollama Workflow**: Reuses `src/llm/shader-llm-client.js` (including Anthropic's `anthropic-dangerous-direct-browser-access` header) with `AbortController` cancellation and a 2-retry GPU compile-error repair loop. API keys live strictly in JS closure memory for the current tab session—never written to `localStorage`, `sessionStorage`, cookies, URLs, or exported templates—and are wiped on **Clear Key** and `pagehide`.

### 5. PWA Offline & Subpath Portability

Precache all newly imported shared modules (`src/shader-template.js`, `src/custom-shader-studio.js`, `src/avatar-settings.js`, `src/shaders/custom-shader-validator.js`, `src/llm/shader-prompt.js`, `src/llm/shader-llm-client.js`) in `sw.js`:
- `sw.js` already ignores `POST` and cross-origin requests, so optional BYOK/Ollama API calls pass straight through to the network without caching.
- Add the `./index.html#custom` (**Custom Studio**) shortcut to `manifest.webmanifest` and extend `auditPwa()` in `scripts/build-pwa.js` to require `#custom` and enforce full transitive precaching and `./`-relative subpath safety.

### 6. WCAG 2.2 AA Accessibility

- Every new `<input>`, `<select>`, and `<textarea>` has an explicit `<label for="...">`.
- Single-key shortcuts (`1`–`4`, `F`, `P`, `R`) ignore focused `INPUT`, `TEXTAREA`, `SELECT`, and `contentEditable` elements so GLSL editing and prompt typing never trigger tab switches or fullscreen toggles.
- Live status updates use `role="status"` (`aria-live="polite"`); static validation, WebGL2 compile, and template import errors use `role="alert"`.
- High-contrast `#fde047` `:focus-visible` outlines extend to `textarea` and `summary`; layout stays fluid (`max-width: 800px`) for 400% zoom reflow and respects `@media (forced-colors: active)` and `@media (prefers-reduced-motion: reduce)`.

### 7. Privacy & Security Hygiene

- Zero file header comments on new JS files; minimal, intent-only inline comments.
- No `innerHTML` injection anywhere in `src/custom-shader-studio.js` or `src/shader-template.js`.
- API keys never persisted or exported; forbidden local-sideload strings (`install-local`, `Load unpacked`, `about:debugging`, `build-extension.sh`) excluded from `index.html` and `docs.html`.

---

## Ordered Implementation Steps

1. **Create `src/shader-template.js`**: Implement filename slugifier, privacy-safe template builder/parser wrapping `serializeAvatarSettings()` / `parseAvatarSettings()`, external AI prompt/repair formatters wrapping `buildGenerationMessages()` / `buildRepairMessages()`, and a WebKit-safe text download helper.
2. **Create `src/custom-shader-studio.js`**: Implement the dependency-injected Custom Studio controller covering starter chips, character counter, editor validation/atomic compile/revert/reset, clipboard prompt & repair-prompt copy, optional BYOK/Ollama generation with 2-retry GPU compile-error repair & `AbortController` cancel, template `.json` export/import & `.frag` download, and in-memory key clearing on **Clear Key** / `destroy()`.
3. **Update `styles/site.css`**: Add accessible dark-theme styles for `#controls-custom`, monospace `.code-editor`, starter preset chips, collapsible `<details>` panels, template action rows, `textarea`/`summary` `:focus-visible` outlines, forced-colors support, and 400% zoom reflow.
4. **Update `index.html`**: Add `#tab-custom` / `#controls-custom`, `#custom` URL hash and key `4` shortcut (updating `#shortcuts-toggle` label to `1–4, F, P`), `programs.custom` + `programs.cameraPrep` + `TEXTURE3` camera prep + `clearCameraTexture()` + `webglcontextlost` recovery, replace `.demo-callout` with export-to-extension guidance, and wire `createCustomShaderStudio()`.
5. **Update `manifest.webmanifest`, `sw.js`, and `scripts/build-pwa.js`**: Add the `./index.html#custom` shortcut and updated description in `manifest.webmanifest`; precache all newly imported transitive modules in `sw.js`; extend `auditPwa()` to require `#custom` and verify transitive coverage and subpath safety.
6. **Update `src/site-config.js`, `docs.html`, `privacy.html`, `README.md`, `PRODUCT_VISION.md`, and `.github/workflows/deploy-pages.yml.disabled`**: Reflect the web Custom Shader Studio, session-only key boundary, template export/import workflow, updated shortcuts (`1–4`), and add new test suites & `deno check` targets to `deploy-pages.yml.disabled` (keeping `.disabled`).
7. **Rebuild `dist/pwa/` via `./build-pwa.sh`**: Regenerate deterministic `CACHE_VERSION`, stage all new modules, and confirm `auditPagesBundle()` passes (when implementing).
8. **Write/update Deno test suites**: Add `tests/shader-template.test.js` and `tests/custom-shader-studio.test.js`; update `tests/shader-contract.test.js`, `tests/accessibility.test.js`, `tests/pwa-package.test.js`, `tests/pwa-service-worker.test.js`, and `tests/github-pages.test.js` (without running tests automatically per Luke's Coding Harness).

---

## Files & Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `src/shader-template.js` | Create | Template `.json` builder/parser (privacy-safe defaults), slugifier, prompt formatters, WebKit-safe download helper |
| `src/custom-shader-studio.js` | Create | Dependency-injected Custom Studio controller (editor, chips, compile/revert, prompt copy, BYOK/Ollama + 2-retry repair, export/import, key wipe) |
| `styles/site.css` | Edit | Accessible Custom Studio layout, `.code-editor`, preset chips, `<details>`, `textarea`/`summary` `:focus-visible`, forced-colors & reflow |
| `index.html` | Edit | 4th `Custom` tab/panel, `#custom` hash & key `4`, `programs.custom` + `programs.cameraPrep` (`TEXTURE3`), `clearCameraTexture()`, `webglcontextlost` recovery |
| `manifest.webmanifest` | Edit | Add **Custom Studio** shortcut (`./index.html#custom`) and update description |
| `sw.js` | Edit | Precache `shader-template.js`, `custom-shader-studio.js`, `avatar-settings.js`, `custom-shader-validator.js`, `shader-prompt.js`, and `shader-llm-client.js` |
| `scripts/build-pwa.js` | Edit | Require `#custom` shortcut in `auditPwa()` and verify new transitive modules are precached and subpath-safe |
| `src/site-config.js` | Edit | Update `AVATAR_MODES` entry for `custom` to reflect web studio + extension support |
| `docs.html` | Edit | Update `#getting-started`, `#avatars`, `#custom-ai`, `#profiles`, and `#shortcuts` with studio & template export/import docs |
| `privacy.html` | Edit | Disclose session-only in-memory API key handling in the web Custom Shader Studio (Section 3) |
| `.github/workflows/deploy-pages.yml.disabled` | Edit | Add new test suites and `deno check` modules (keeping `.disabled`) |
| `README.md` | Edit | Document the web Custom Shader Studio and template export/import |
| `PRODUCT_VISION.md` | Edit | Update Tier 1 PWA scope to include Custom Shader Studio and template export |
| `tests/shader-template.test.js` | Create | Unit tests for template export/import, privacy sanitization, slugification, and prompt formatting |
| `tests/custom-shader-studio.test.js` | Create | Unit tests for editor compile/revert/reset, chips, clipboard copy, BYOK + 2-retry repair/cancel, key wipe, and export/import |
| `tests/shader-contract.test.js` | Edit | Verify `Custom` tab/panel, `programs.custom`, `programs.cameraPrep`, `TEXTURE3` prep, `clearCameraTexture()`, and `webglcontextlost` |
| `tests/accessibility.test.js` | Edit | Verify `#tab-custom`/`#controls-custom`, `<textarea>` labels, `textarea`/`summary` `:focus-visible`, and `1–4` shortcut guidance |
| `tests/pwa-package.test.js` | Edit | Assert `#custom` manifest shortcut and precached studio/LLM/template modules |
| `tests/pwa-service-worker.test.js` | Edit | Verify precaching of new modules and non-interception of cross-origin/`POST` LLM fetches |
| `tests/github-pages.test.js` | Edit | Assert updated test suites and `deno check` entries in `deploy-pages.yml.disabled` |

---

## Edge Cases & Pitfalls Addressed

- **Exporting unsaved/broken editor GLSL**: Validate and WebGL2-compile the current editor source before export; block export with clear compiler diagnostics instead of creating a corrupt template.
- **Privacy leak on template export**: Force `camera.enabled: false`, clear `camera.deviceId` and `audio.deviceId`, and never include or persist LLM API keys in exported `.json`, `localStorage`, `sessionStorage`, cookies, or URLs.
- **Filename sanitization**: Handle empty titles, emojis/unicode, path traversal characters (`../`, `/`, `\`), and very long titles (`> 80` chars) cleanly with safe fallback `shader-avatar-template.json`.
- **Markdown code fences from external AI chats**: `validateCustomGlsl()` automatically extracts fenced GLSL blocks pasted straight from Gemini, ChatGPT, or Claude.
- **Atomic WebGL2 program swap & `webglcontextlost` TDR recovery**: Failed compile retains the previous working `programs.custom` without blanking the canvas; GPU context loss falls back safely to **Voice Orb** with an alert.
- **Hardware-enforced camera blur for custom shaders declaring `u_cameraTex`**: `TEXTURE3` camera-prep pass mirrors `src/avatar-engine.js`, and `clearCameraTexture()` purges `TEXTURE1` when the camera stops so stale pixels never linger.
- **Single-key shortcuts while typing**: `1`–`4`, `F`, `P`, and `R` ignore keystrokes inside `INPUT`, `TEXTAREA`, `SELECT`, and `contentEditable` elements.
- **In-flight AI generation races**: Guard double-clicks on **Generate Shader**, support cancellation via `AbortController`, handle tab switches or `pagehide` mid-request cleanly, and surface clear offline/CORS/`OLLAMA_ORIGINS` errors.
- **Importing invalid or non-custom JSON files**: Reject missing `customGlsl`, malformed JSON, GLSL failing static validation or WebGL2 compilation, and handle cancelled empty file picks gracefully.
- **Service Worker cache coverage & LLM bypass**: Precache all newly imported transitive modules in `sw.js` while leaving `POST` and cross-origin LLM requests unintercepted.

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

### Manual End-to-End Checks

1. Run `./build-pwa.sh --serve --subpath Shader-Avatar-Manager`, open `http://localhost:8123/Shader-Avatar-Manager/#custom`, and verify switching via the **Custom** tab and key `4`.
2. **Live GLSL authoring**: Edit code in `#custom-glsl-editor` → **Apply GLSL** → induce a syntax error and confirm the previous working shader stays running → **Copy Repair Prompt** → **Revert** → **Reset Starter**.
3. **Zero-key prompt flow**: Click a starter chip → **Copy AI Prompt** → paste fenced GLSL from an external AI chat → **Apply GLSL**.
4. **Optional BYOK / local Ollama flow**: Expand *Optional: Direct AI Generation*, run **Test Connection** → **Generate Shader** → verify **Cancel** → confirm API key is absent from `localStorage`, `sessionStorage`, and exported `.json`, and cleared after **Clear Key** / reload.
5. **Extension round-trip verification**: Export a `.json` template from `index.html`, open the Shader Avatar extension popup/options (**Import JSON**), import the downloaded file, and confirm the custom shader compiles, renders, and carries over title, prompt, audio, and camera settings with `camera.enabled` off by default.
6. **Camera Privacy Blur check**: With a custom shader declaring `u_cameraTex`, enable **Camera**, toggle **Blur Camera** on/off, then turn **Camera** off and confirm no stale frame remains.
7. **Offline PWA check**: Wait for **Offline ready**, stop the local server, and verify the GLSL editor, **Apply GLSL**, **Revert**, **Copy AI Prompt**, **Export Template**, **Download GLSL**, and **Import Template** all work offline.
8. **Accessibility & 400% zoom reflow check**: Verify `320px` viewport reflow with no horizontal scrolling, keyboard-only navigation across `#tab-custom` / `#controls-custom`, `#fde047` focus rings on `textarea` and `summary`, and single-key shortcuts suppressed while typing.
