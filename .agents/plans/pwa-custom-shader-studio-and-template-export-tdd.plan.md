# Port Extension Custom Shader UI & JSON Export/Import to PWA — TDD Plan

> Specification / architecture plan: [pwa-custom-shader-studio-and-template-export.plan.md](./pwa-custom-shader-studio-and-template-export.plan.md)

## Goal

Implement [pwa-custom-shader-studio-and-template-export.plan.md](./pwa-custom-shader-studio-and-template-export.plan.md) using strict **Red → Green → Refactor** TDD to port the existing **Custom** shader tab (`extension/popup.html`), LLM setup form (`extension/options.html`), and portable profile **Export JSON / Import JSON** (`shader-avatar-profile.json`) into the PWA live demo (`index.html`) by reusing `createAvatarEngine()` and extracting one shared `src/custom-shader-panel.js` module—adding zero new features—with offline caching, subpath-safe GitHub Pages portability, WCAG 2.2 AA accessibility, and zero regressions to extension builds and tests.

## Scope

### In Scope

- **Shared Custom Shader panel & LLM form helper** (`src/custom-shader-panel.js`): Extract `createCustomShaderPanel()`, `bindLlmConfigForm()`, `deriveTitleFromPrompt()`, and `isLlmConfigured()`.
- **Extension delegation** (`src/extension/popup-controller.js`, `extension/options.js`, `scripts/build-extension.js`): Delegate `#panel-custom` and `#llm-setup` form handling to `src/custom-shader-panel.js` and sync to `extension/lib/custom-shader-panel.js` (`LIB_FILES` only).
- **Landing page refactor & Custom tab UI** (`index.html`, `styles/site.css`): Replace the duplicated inline WebGL2 loop with `createAvatarEngine()`, add `#tab-custom` / `#controls-custom` (`#custom` hash, key `4`), mount `createCustomShaderPanel()` + `bindLlmConfigForm()`, wire **Export JSON / Import JSON** via `src/avatar-settings.js`, and port Custom tab CSS from `extension/popup.css`.
- **Service Worker precaching, manifest & audit** (`sw.js`, `manifest.webmanifest`, `scripts/build-pwa.js`): Precache the 6 newly imported shared modules, add `./index.html#custom` shortcut, and require `#custom` in `auditPwa()`.
- **Site config, docs, privacy policy & workflow sync** (`src/site-config.js`, `docs.html`, `privacy.html`, `.github/workflows/deploy-pages.yml.disabled`, `README.md`, `PRODUCT_VISION.md`).
- **Synced build rebuilds (during implementation)**: `./build-extension.sh` and `./build-pwa.sh`.

### Out of Scope

- **No new non-extension features**: no template wrapper module, no custom template title input or filename slugification, no `.frag` download, no prompt-copy / repair-prompt-copy buttons or clipboard helpers, and no uniform contract reference table.
- No changes to extension manifests, `extension/background.js`, `PAGE_BRIDGE_GRAPH`, or store packagers (`scripts/build-firefox.js`, `scripts/package-cws.js`, `scripts/build-safari.js`).
- No server-side LLM proxy, user accounts, cloud galleries, external CDN code editors, `localStorage`/`sessionStorage` API key persistence, or renaming `.github/workflows/deploy-pages.yml.disabled`.

---

## Requirements Traceability Matrix

| ID | Requirement / Risk | TDD Phase | Source File(s) | Target Test File(s) |
| --- | --- | --- | --- | --- |
| `PORT-1` | Shared `createCustomShaderPanel()`, `bindLlmConfigForm()`, `deriveTitleFromPrompt()`, `isLlmConfigured()` + JSDoc contract | Phase 1 | `src/custom-shader-panel.js` | `tests/custom-shader-panel.test.js`, `tests/src-jsdoc-contract.test.js` |
| `PORT-2` | Extension delegates `#panel-custom` and `#llm-setup` to shared module and syncs `LIB_FILES` (never `PAGE_BRIDGE_GRAPH`) | Phase 2 | `src/extension/popup-controller.js`, `extension/options.js`, `scripts/build-extension.js` | `tests/extension-package.test.js`, `tests/popup-controller.test.js` |
| `PORT-3` | `index.html` reuses `createAvatarEngine()`, mounts Custom tab + LLM setup + Export/Import JSON, and `styles/site.css` ports extension Custom styles | Phase 3 | `index.html`, `styles/site.css` | `tests/shader-contract.test.js`, `tests/accessibility.test.js` |
| `PORT-4` | `sw.js` precaches 6 new shared modules (bypassing `POST`/cross-origin LLM fetches); manifest & `auditPwa()` require `#custom` | Phase 4 | `sw.js`, `manifest.webmanifest`, `scripts/build-pwa.js` | `tests/pwa-service-worker.test.js`, `tests/pwa-package.test.js` |
| `PORT-5` | Site config, docs, privacy policy session-only key disclosure, workflow test/`deno check` list & repo docs sync | Phase 5 | `src/site-config.js`, `docs.html`, `privacy.html`, `.github/workflows/deploy-pages.yml.disabled`, `README.md`, `PRODUCT_VISION.md` | `tests/site-config.test.js`, `tests/accessibility.test.js`, `tests/github-pages.test.js` |
| `PORT-6` | Regenerate synced extension lib & PWA bundle (`./build-extension.sh`, `./build-pwa.sh`) | Phase 6 | `extension/lib/*`, `dist/pwa/*` | `tests/extension-package.test.js`, `tests/pwa-package.test.js` |

---

## TDD Workflow & Harness Rules

1. **Red**: Write or update failing deterministic `Deno.test` cases (happy paths + realistic sad/edge paths) before editing production code.
2. **Green**: Implement the smallest change needed to pass the tested behavior without refactoring unrelated code.
3. **Refactor**: Keep comments minimal and intent-only; zero file header comments on new JS files, and remove any existing top-of-file header comment on modified files.
4. **Manual Verification Gate**: Per Luke's Coding Harness, the assistant does not run `deno test` directly; Luke runs the listed checks manually.

---

## Ordered Phased TDD Implementation Steps

### Phase 1: Extract Shared Custom Shader Panel & LLM Form Helper (`PORT-1`)
**Target Source**: `src/custom-shader-panel.js`
**Target Tests**: `tests/custom-shader-panel.test.js`, `tests/src-jsdoc-contract.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - `deriveTitleFromPrompt()` trims whitespace, defaults empty input to `"Custom Avatar"`, and truncates prompts longer than 48 chars with `"..."`.
  - `isLlmConfigured()` requires non-empty `apiKey` for `gemini`/`openai`/`anthropic`, and accepts `endpointUrl`, `model`, or `apiKey` for `custom`.
  - `createCustomShaderPanel()` updates `#custom-prompt-count` (`N/500`), populates prompt when clicking a starter preset chip, runs **Generate Avatar** → compiles candidate GLSL → promotes shader and enables **Revert**, supports **Cancel**, **Revert**, **Apply GLSL**, and **Reset Starter**.
  - Automatic repair retries once on `INVALID_GLSL` static validation failure and up to **2 times** on WebGL2 compile errors before promoting the working shader.
  - `bindLlmConfigForm()` switches default endpoint/model/placeholders when changing `Provider` (preserving custom non-default values), reads sanitized form config, invokes injected `testConnectionFn`, and clears the API key via `clearKeyFn`.
  - `tests/src-jsdoc-contract.test.js` entry verifies JSDoc tags, `@typedef`s, and no file header comments on `src/custom-shader-panel.js`.
- **Sad / edge paths**:
  - Empty prompt shows an inline error and focuses `#custom-prompt`; unconfigured LLM shows setup error/button.
  - Double-clicking **Generate Avatar** while generating/repairing does not start a duplicate request; **Cancel** aborts cleanly and resets UI state.
  - Exhausting repair retries restores the previous working shader and reports the compiler error.
  - Failed **Apply GLSL** preserves the previous active shader and displays the compiler/validation error.
  - `destroy()` aborts in-flight requests, removes listeners, and wipes any in-memory API key without touching `localStorage` or `sessionStorage`.

#### Green — Implementation Changes
- Create `src/custom-shader-panel.js` exporting `createCustomShaderPanel()`, `bindLlmConfigForm()`, `deriveTitleFromPrompt()`, and `isLlmConfigured()`.

---

### Phase 2: Delegate Extension UI to Shared Module (`PORT-2`)
**Target Sources**: `src/extension/popup-controller.js`, `extension/options.js`, `scripts/build-extension.js`
**Target Tests**: `tests/extension-package.test.js`, `tests/popup-controller.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - `tests/extension-package.test.js` includes `["src/custom-shader-panel.js", "extension/lib/custom-shader-panel.js"]` in its sync `pairs` check.
  - Existing `tests/popup-controller.test.js` continues to pass unchanged (same DOM IDs, storage keys, `sendRuntimeMessage` protocol, and `Configure LLM in Setup` behavior).
- **Sad / edge paths**:
  - `extension/page-bridge.js` must NOT bundle `createCustomShaderPanel` or `bindLlmConfigForm` (keeping `PAGE_BRIDGE_GRAPH` untouched).

#### Green — Implementation Changes
- Refactor `src/extension/popup-controller.js` to delegate `#panel-custom` to `createCustomShaderPanel()` with its existing `sendRuntimeMessage` + `webext-api.js` adapter.
- Refactor `extension/options.js` to delegate `#llm-setup` provider/placeholder/form handling to `bindLlmConfigForm()`.
- Add `["src/custom-shader-panel.js", "extension/lib/custom-shader-panel.js"]` to `LIB_FILES` in `scripts/build-extension.js`.

---

### Phase 3: Refactor `index.html` to Reuse `createAvatarEngine()` & Shared Custom Panel (`PORT-3`)
**Target Sources**: `index.html`, `styles/site.css`
**Target Tests**: `tests/shader-contract.test.js`, `tests/accessibility.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - `index.html` imports `createAvatarEngine` from `./src/avatar-engine.js`, `createCustomShaderPanel` / `bindLlmConfigForm` from `./src/custom-shader-panel.js`, `generateShader` / `testLlmConnection` from `./src/llm/shader-llm-client.js`, and `serializeAvatarSettings` / `parseAvatarSettings` from `./src/avatar-settings.js` (while retaining `./src/audio-analysis.js` for `#audio-meter`).
  - `index.html` contains `#tab-custom` (`role="tab"`, `aria-controls="controls-custom"`) and `#controls-custom` (`role="tabpanel"`, `aria-labelledby="tab-custom"`) with exact extension controls (`#custom-prompt`, `#custom-prompt-count`, `#custom-presets`, `#custom-generate-btn`, `#custom-cancel-btn`, `#custom-revert-btn`, `#custom-gen-status`, `<details id="custom-llm-details">`, `<details id="custom-glsl-details">`, `#custom-glsl-editor`, `#custom-apply-glsl-btn`, `#custom-reset-glsl-btn`, `data-audio-toggle="custom"`, `data-camera-toggle="custom"`, `#custom-reset-btn`).
  - `index.html` includes **Export JSON** / **Import JSON** (`#export-btn`, `#import-btn`, `#import-file`), `#custom` hash handling, key `4`, and `#shortcuts-toggle` label `Single-key shortcuts (1–4, F, P)`.
  - Every `<input>`, `<select>`, and `<textarea>` across `index.html`, `docs.html`, and `privacy.html` has an explicit `<label for="...">` or `aria-label`.
  - `styles/site.css` includes ported Custom tab classes (`.field-group`, `.field-header`, `.preset-chips`, `.chip-btn`, `.glsl-details`, `.code-editor`, `.profile-actions`), `textarea`/`summary` in `:focus-visible`, fluid `max-width: 800px` reflow, and `@media (forced-colors: active)`.
- **Sad / edge paths**:
  - Single-key shortcut handler ignores `INPUT`, `SELECT`, `TEXTAREA`, and `isContentEditable`.
  - `index.html` contains zero inline duplicated `createProgram`/shader-compilation loop logic, zero `innerHTML` assignments for custom shader UI, and zero forbidden local-install strings (`install-local`, `Load unpacked`, `about:debugging`, `build-extension.sh`).

#### Green — Implementation Changes
- Update `styles/site.css` with ported Custom tab styles and `textarea`/`summary` `:focus-visible` rules.
- Update `index.html` to delegate WebGL2 rendering to `createAvatarEngine()`, add `#tab-custom` / `#controls-custom`, mount `createCustomShaderPanel()` + `bindLlmConfigForm()` with an in-page session-only `shader-llm-client.js` adapter, wire **Export JSON / Import JSON** using `serializeAvatarSettings()` / `parseAvatarSettings()`, clear keys/abort on `pagehide`, and update `.demo-callout`.

---

### Phase 4: Service Worker Precaching, Manifest `#custom` Shortcut & Audit (`PORT-4`)
**Target Sources**: `sw.js`, `manifest.webmanifest`, `scripts/build-pwa.js`
**Target Tests**: `tests/pwa-service-worker.test.js`, `tests/pwa-package.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - `sw.js` `install` precaches `./src/avatar-engine.js`, `./src/avatar-settings.js`, `./src/shaders/custom-shader-validator.js`, `./src/llm/shader-prompt.js`, `./src/llm/shader-llm-client.js`, and `./src/custom-shader-panel.js`.
  - `manifest.webmanifest` includes `./index.html#custom` (**Custom**) shortcut alongside `#horizon`, `#singularity`, `#voice`, and `./docs.html`.
  - `auditPwa()` passes and reports all 6 new modules inside `moduleGraph` and `PRECACHE_ASSETS`.
- **Sad / edge paths**:
  - Cross-origin `POST` requests to LLM endpoints and `POST` requests to local Ollama (`http://localhost:11434/...`) remain unintercepted by `sw.js`.
  - `auditPwa()` rejects a `manifest.webmanifest` missing `#custom` in `shortcuts` and rejects a `sw.js` missing `./src/custom-shader-panel.js` or `./src/avatar-engine.js`.

#### Green — Implementation Changes
- Add the 6 newly imported shared modules to `PRECACHE_ASSETS` in `sw.js`.
- Update `manifest.webmanifest` description and add the `./index.html#custom` shortcut.
- Update `auditPwa()` in `scripts/build-pwa.js` to require `#custom` in `requiredHashes`.

---

### Phase 5: Site Config, Docs, Privacy Policy, Workflow & Repo Docs (`PORT-5`)
**Target Sources**: `src/site-config.js`, `docs.html`, `privacy.html`, `.github/workflows/deploy-pages.yml.disabled`, `README.md`, `PRODUCT_VISION.md`
**Target Tests**: `tests/site-config.test.js`, `tests/accessibility.test.js`, `tests/github-pages.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - `AVATAR_MODES` entry for `custom` reflects both the web demo and browser extension.
  - `docs.html` documents the ported Custom tab, `shader-avatar-profile.json` export/import, and `1–4` shortcuts.
  - `privacy.html` Section 3 discloses session-only in-memory API key handling on the web demo.
  - `deploy-pages.yml.disabled` runs `tests/custom-shader-panel.test.js`, `tests/avatar-engine.test.js`, `tests/avatar-settings.test.js`, `tests/custom-shader-validator.test.js`, `tests/shader-prompt.test.js`, and `tests/shader-llm-client.test.js` and type-checks the new `src/` modules.
- **Sad / edge paths**:
  - `.github/workflows/deploy-pages.yml.disabled` stays disabled (no active `deploy-pages.yml`), and `docs.html` contains zero forbidden local-install strings.

#### Green — Implementation Changes
- Update `src/site-config.js`, `docs.html`, `privacy.html`, `.github/workflows/deploy-pages.yml.disabled`, `README.md`, and `PRODUCT_VISION.md`.

---

### Phase 6: Rebuild Synced Outputs (`PORT-6`)
**Target Outputs**: `extension/lib/*`, `dist/pwa/*`
**Target Tests**: `tests/extension-package.test.js`, `tests/pwa-package.test.js`

#### Green — Build Steps (During Implementation)
- Run `./build-extension.sh` so `extension/lib/custom-shader-panel.js` matches `src/custom-shader-panel.js`.
- Run `./build-pwa.sh` to update `sw.js` `CACHE_VERSION`, stage all precached modules in `dist/pwa/`, and pass `auditPagesBundle()`.

---

## Files & Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `src/custom-shader-panel.js` | Create | Shared dependency-injected Custom tab panel & LLM config form helpers |
| `src/extension/popup-controller.js` | Edit | Delegate `#panel-custom` to `createCustomShaderPanel()` |
| `extension/options.js` | Edit | Delegate `#llm-setup` provider/placeholder/form handling to `bindLlmConfigForm()` |
| `scripts/build-extension.js` | Edit | Add `src/custom-shader-panel.js` → `extension/lib/custom-shader-panel.js` to `LIB_FILES` |
| `styles/site.css` | Edit | Port Custom tab styles from `extension/popup.css`, `textarea`/`summary` `:focus-visible`, forced-colors & reflow |
| `index.html` | Edit | Reuse `createAvatarEngine()`, add `#tab-custom`/`#controls-custom`, mount shared panel + LLM form, wire Export/Import JSON |
| `manifest.webmanifest` | Edit | Add `./index.html#custom` shortcut and updated description |
| `sw.js` | Edit | Precache 6 newly imported shared modules |
| `scripts/build-pwa.js` | Edit | Require `#custom` shortcut in `auditPwa()` |
| `src/site-config.js` | Edit | Update `AVATAR_MODES` `custom` summary |
| `docs.html` | Edit | Update `#getting-started`, `#avatars`, `#custom-ai`, `#profiles`, and `#shortcuts` (`1–4`) |
| `privacy.html` | Edit | Disclose session-only in-memory web API keys (Section 3) |
| `.github/workflows/deploy-pages.yml.disabled` | Edit | Add new test suites and `deno check` targets (keeping `.disabled`) |
| `README.md` | Edit | Document ported Custom tab & JSON export/import on web demo |
| `PRODUCT_VISION.md` | Edit | Update Tier 1 PWA scope |
| `tests/custom-shader-panel.test.js` | Create | Unit tests for `src/custom-shader-panel.js` |
| `tests/extension-package.test.js` | Edit | Sync check for `extension/lib/custom-shader-panel.js` and isolation check on `page-bridge.js` |
| `tests/src-jsdoc-contract.test.js` | Edit | JSDoc contract check for `src/custom-shader-panel.js` |
| `tests/shader-contract.test.js` | Edit | Contract checks for `createAvatarEngine()` reuse and Custom tab parity |
| `tests/accessibility.test.js` | Edit | Checks for `#tab-custom`, `<textarea>` labels, `textarea`/`summary` `:focus-visible`, and `1–4` shortcuts |
| `tests/pwa-package.test.js` | Edit | `#custom` shortcut and precached module audit tests |
| `tests/pwa-service-worker.test.js` | Edit | Precache & LLM `POST`/cross-origin bypass tests |
| `tests/github-pages.test.js` | Edit | Workflow test & `deno check` coverage assertions |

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

### Manual End-to-End & Extension Round-Trip Checks

1. Run `./build-pwa.sh --serve --subpath Shader-Avatar-Manager`, open `http://localhost:8123/Shader-Avatar-Manager/#custom`, and verify switching via the **Custom** tab and key `4`.
2. Exercise **View / Edit GLSL** (**Apply GLSL**, syntax error retaining previous shader, **Reset Starter**, **Revert**).
3. Expand **LLM Setup**, test provider switching, **Test Connection** → **Generate Avatar** → **Cancel**; confirm API key is absent from `localStorage`, `sessionStorage`, and exported `shader-avatar-profile.json`, and wiped on **Clear API Key** / reload.
4. Click **Export JSON** on `index.html`, import `shader-avatar-profile.json` in the Shader Avatar extension (**Import JSON**), and verify shader compilation, rendering, and `camera.enabled: false` default.
5. Verify **Blur Camera** hardware enforcement (`TEXTURE3`) with a custom shader declaring `u_cameraTex`, and verify no stale frame when stopping the camera.
6. Verify full offline functionality (after **Offline ready**) and 400% zoom reflow (`320px` width) with keyboard-only navigation.
