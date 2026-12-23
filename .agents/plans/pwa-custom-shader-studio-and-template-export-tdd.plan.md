# PWA Custom Shader Studio & Template Export — TDD Implementation Plan

> Specification / architecture plan: [pwa-custom-shader-studio-and-template-export.plan.md](./pwa-custom-shader-studio-and-template-export.plan.md)

## Goal

Implement [pwa-custom-shader-studio-and-template-export.plan.md](./pwa-custom-shader-studio-and-template-export.plan.md) using strict **Red → Green → Refactor** TDD to add a 4th **Custom** shader studio tab on the PWA landing page (`index.html`) supporting offline GLSL editing, zero-key external AI prompt copy, optional session-only BYOK/Ollama generation with 2-retry GPU auto-repair, hardware-enforced privacy-blurred camera compositing, and extension-compatible `.json` / `.frag` template export and import—with zero external runtime dependencies, subpath-safe GitHub Pages portability, offline caching, WCAG 2.2 AA accessibility, and zero regressions to existing browser extension targets.

## Scope

### In Scope

- **Template serialization, parsing, slugification & prompt helpers** (`src/shader-template.js`): Extension-compatible `.json` template builder/parser with privacy-safe defaults, filename slugifier, external AI generation/repair prompt formatters, and WebKit-safe text download helper.
- **Custom Shader Studio controller** (`src/custom-shader-studio.js`): Dependency-injected controller for starter chips, character counter, atomic validate/compile/revert/reset, clipboard prompt copy, optional session-only BYOK/Ollama generation with 2-retry GPU compile-error repair & cancellation, export/import, and memory key cleanup on `destroy()`.
- **Landing page Custom Studio UI, WebGL2 parity & stylesheet** (`index.html`, `styles/site.css`): `#tab-custom`, `#controls-custom`, `#custom` hash & key `4`, `programs.custom` + `programs.cameraPrep` (`TEXTURE3`), `clearCameraTexture()`, `webglcontextlost` fallback to **Voice Orb**, and accessible editor/chip/`<details>` styling.
- **Service Worker precaching & LLM bypass** (`sw.js`): Precache all newly imported shared modules while leaving `POST` and cross-origin LLM requests unintercepted.
- **Manifest `#custom` shortcut & PWA build audit** (`manifest.webmanifest`, `scripts/build-pwa.js`): Add **Custom Studio** shortcut and extend `auditPwa()`.
- **Site config, docs, privacy policy & workflow sync** (`src/site-config.js`, `docs.html`, `privacy.html`, `.github/workflows/deploy-pages.yml.disabled`).
- **PWA bundle rebuild & repo docs sync** (`dist/pwa/*`, `README.md`, `PRODUCT_VISION.md`).

### Out of Scope

- Modifying browser extension runtime or packaging files (`extension/`, `src/extension/`, `scripts/build-extension.js`, `scripts/build-firefox.js`, `scripts/package-cws.js`, `scripts/build-safari.js`, `dist/cws/`, `dist/firefox/`, `safari/`).
- Server-side LLM key proxies, user accounts, cloud galleries, or external CDN code editors (CodeMirror/Monaco).
- Persisting BYOK API keys to `localStorage` / `sessionStorage`, or adding `?clean=1` Clean Feed mode.
- Renaming `.github/workflows/deploy-pages.yml.disabled` automatically.

---

## Requirements Traceability Matrix

| ID | Requirement / Risk | TDD Phase | Source File(s) | Target Test File(s) |
| --- | --- | --- | --- | --- |
| `STUDIO-1` | Extension-compatible template export/import, privacy-safe defaults, filename slugification, prompt formatting & download helper | Phase 1 | `src/shader-template.js` | `tests/shader-template.test.js` |
| `STUDIO-2` | Dependency-injected Custom Studio controller (editor, chips, atomic compile/revert, prompt copy, BYOK + 2-retry repair/cancel, key wipe, export/import) | Phase 2 | `src/custom-shader-studio.js` | `tests/custom-shader-studio.test.js` |
| `STUDIO-3` | Landing page 4th `Custom` tab, `programs.custom` + `programs.cameraPrep` (`TEXTURE3`), `clearCameraTexture()`, `webglcontextlost`, & WCAG 2.2 AA stylesheet | Phase 3 | `index.html`, `styles/site.css` | `tests/shader-contract.test.js`, `tests/accessibility.test.js` |
| `STUDIO-4` | Service Worker precaching of studio/template/LLM modules & bypass of cross-origin/`POST` LLM fetches | Phase 4 | `sw.js` | `tests/pwa-service-worker.test.js` |
| `STUDIO-5` | Manifest `#custom` shortcut & multi-page transitive module audit in `auditPwa()` | Phase 5 | `manifest.webmanifest`, `scripts/build-pwa.js` | `tests/pwa-package.test.js` |
| `STUDIO-6` | Site config, docs, privacy policy session-only key disclosure & GitHub Pages workflow sync | Phase 6 | `src/site-config.js`, `docs.html`, `privacy.html`, `.github/workflows/deploy-pages.yml.disabled` | `tests/site-config.test.js`, `tests/accessibility.test.js`, `tests/github-pages.test.js` |
| `STUDIO-7` | PWA bundle rebuild & repo docs sync | Phase 7 | `dist/pwa/*`, `README.md`, `PRODUCT_VISION.md` | `tests/pwa-package.test.js` |

---

## TDD Workflow & Harness Rules

1. **Red**: Write or update failing deterministic `Deno.test` cases (covering both happy paths and realistic sad/edge paths) in each phase's target test file(s) before changing production code.
2. **Green**: Implement the smallest production change needed to satisfy the tested behavior without refactoring unrelated code.
3. **Refactor**: Keep comments minimal and intent-only; never add file header comments to new files, and remove any existing top-of-file header comment if a modified file has one.
4. **Manual Verification Gate**: Per Luke's Coding Harness, the assistant writes tests and production code without running `deno test` directly; Luke runs the listed checks manually.

---

## Ordered Phased TDD Implementation Steps

### Phase 1: Shader Template Serialization, Slugification & Prompt Helpers (`STUDIO-1`)
**Target Source**: `src/shader-template.js`
**Target Tests**: `tests/shader-template.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - `slugifyTemplateName()` turns normal titles (e.g., `"Neon Fox v2!"`) into lowercase hyphenated slugs (`"neon-fox-v2"`).
  - `buildTemplateFilename()` returns `"shader-avatar-template-<slug>.json"` for JSON templates and `"<slug>.frag"` for raw GLSL.
  - `buildShaderTemplateJson()` produces extension-compatible JSON parseable by `parseAvatarSettings()` with `shader: "custom"`, `custom: { title, prompt, updatedAt, audioReactive, cameraEnabled }`, audio/camera tuning, and validated `customGlsl` (stripping markdown fences).
  - `parseShaderTemplateJson()` returns `{ ok: true, settings, customGlsl }` for valid custom templates.
  - `formatExternalAiPrompt()` and `formatExternalRepairPrompt()` include the full GLSL ES 3.00 contract prompt built from `buildGenerationMessages()` and `buildRepairMessages()`.
  - `downloadTextFile()` creates a Blob anchor download with the given filename and defers `URL.revokeObjectURL()` for WebKit safety.
- **Sad / edge paths**:
  - `slugifyTemplateName()` handles empty strings, whitespace, unicode/emoji-only input, path traversal (`../secret/path`), and titles longer than 80 chars, falling back cleanly to `"shader-avatar-template.json"` (or `"custom-shader.frag"`).
  - `buildShaderTemplateJson()` forces `camera.enabled: false`, `camera.deviceId: ""`, `audio.deviceId: ""`, and excludes any injected API keys or `llmConfig` fields.
  - `buildShaderTemplateJson()` returns `{ ok: false, error }` when GLSL is empty or fails `validateCustomGlsl()`.
  - `parseShaderTemplateJson()` rejects empty input, malformed JSON, non-object JSON, templates missing `customGlsl`, and templates with invalid GLSL.

#### Green — Implementation Changes
- Create `src/shader-template.js` exporting `slugifyTemplateName()`, `buildTemplateFilename()`, `buildShaderTemplateJson()`, `parseShaderTemplateJson()`, `formatExternalAiPrompt()`, `formatExternalRepairPrompt()`, and `downloadTextFile()`.

---

### Phase 2: Dependency-Injected Custom Shader Studio Controller (`STUDIO-2`)
**Target Source**: `src/custom-shader-studio.js`
**Target Tests**: `tests/custom-shader-studio.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Clicking a starter chip from `STARTER_AVATAR_PROMPTS` populates `#custom-prompt` and updates `#custom-prompt-count` (`N/500`).
  - **Apply GLSL** validates (stripping markdown fences), compiles via injected `compileCustomShader()`, swaps live shader, enables **Revert**, and clears previous error/repair button state.
  - **Revert** restores the previous working GLSL and **Reset Starter** loads `DEFAULT_CUSTOM_FRAGMENT_SHADER`.
  - **Copy AI Prompt** and **Copy Repair Prompt** write formatted prompts via injected clipboard helper and announce status politely.
  - Optional BYOK **Generate Shader** calls injected `generateShaderFn`, compiles the result, and retries up to **2 times** with `gl.getShaderInfoLog()` repair context when WebGL2 compilation fails before promoting the working shader.
  - **Test Connection** calls injected `testConnectionFn` and reports success/error cleanly.
  - **Export Template (`.json`)** validates and compiles current editor GLSL before invoking `downloadTextFile()` with a privacy-safe `.json` template; **Download GLSL (`.frag`)** downloads validated raw GLSL.
  - **Import Template (`.json`)** parses the file via `parseShaderTemplateJson()`, compiles its `customGlsl`, updates title/prompt/editor/toggles, and activates the **Custom** tab.
- **Sad / edge paths**:
  - Failed **Apply GLSL** (static validation or WebGL2 compile error) keeps the previous working shader active, surfaces an accessible error message, and reveals **Copy Repair Prompt**.
  - **Export Template (`.json`)** blocks export with diagnostics if the current editor GLSL fails validation or compilation.
  - Double-clicking **Generate Shader** while a request is in flight is ignored; **Cancel** aborts via `AbortController` and resets UI state cleanly.
  - Exhausting 2 auto-repair retries preserves the previous working shader and exposes **Copy Repair Prompt**; network/CORS errors display actionable `OLLAMA_ORIGINS` / endpoint guidance.
  - **Clear Key** and `destroy()` wipe the in-memory API key and input value without ever touching `localStorage` or `sessionStorage`.
  - Importing malformed JSON, a template missing `customGlsl`, GLSL failing compile, or cancelling an empty file selection leaves existing state untouched and shows clear feedback.

#### Green — Implementation Changes
- Create `src/custom-shader-studio.js` exporting dependency-injected `createCustomShaderStudio(options)`.

---

### Phase 3: Landing Page Custom Studio UI, WebGL2 Parity & Stylesheet (`STUDIO-3`)
**Target Sources**: `index.html`, `styles/site.css`
**Target Tests**: `tests/shader-contract.test.js`, `tests/accessibility.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - `index.html` contains `#tab-custom` (`role="tab"`, `aria-controls="controls-custom"`) and `#controls-custom` (`role="tabpanel"`, `aria-labelledby="tab-custom"`) with per-shader `data-audio-toggle="custom"` and `data-camera-toggle="custom"`.
  - Module script imports `DEFAULT_CUSTOM_FRAGMENT_SHADER`, `DEFAULT_CUSTOM_CAMERA`, `CAMERA_PREP_FRAGMENT_SHADER`, `clearCameraTexture`, and `createCustomShaderStudio`.
  - `index.html` compiles `programs.custom` and `programs.cameraPrep`, allocates `cameraInputTarget` on `TEXTURE3`, clears `TEXTURE1` via `clearCameraTexture()`, handles `webglcontextlost` with **Voice Orb** fallback, and supports `#custom` hash and key `4`.
  - Every `<input>`, `<select>`, and `<textarea>` across `index.html`, `docs.html`, and `privacy.html` has an explicit `<label for="...">` or `aria-label`.
  - `styles/site.css` styles `.code-editor`, starter chips, `<details>`, includes `textarea` and `summary` in `:focus-visible`, keeps fluid `max-width: 800px` reflow (no fixed `width: 800px;`), and preserves `@media (forced-colors: active)`.
- **Sad / edge paths**:
  - Single-key shortcut handler continues to ignore `INPUT`, `SELECT`, `TEXTAREA`, and `isContentEditable` so typing GLSL or prompts never triggers `1–4`, `F`, or `P`.
  - `#controls-custom` error/status regions expose `role="alert"` and `role="status"` (`aria-live="polite"`), and `index.html` still contains zero forbidden local-install strings (`install-local`, `Load unpacked`, `about:debugging`, `build-extension.sh`).

#### Green — Implementation Changes
- Update `styles/site.css` with accessible Custom Studio styling.
- Update `index.html` with `#tab-custom`, `#controls-custom`, updated `#shortcuts-toggle` label (`1–4, F, P`), export-to-extension callout, WebGL2 custom shader + `TEXTURE3` camera prep + `clearCameraTexture()` + `webglcontextlost` recovery, and `createCustomShaderStudio()` wiring.

---

### Phase 4: Service Worker Precaching & LLM Bypass (`STUDIO-4`)
**Target Source**: `sw.js`
**Target Tests**: `tests/pwa-service-worker.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - `install` precaches `./src/shader-template.js`, `./src/custom-shader-studio.js`, `./src/avatar-settings.js`, `./src/shaders/custom-shader-validator.js`, `./src/llm/shader-prompt.js`, and `./src/llm/shader-llm-client.js`.
- **Sad / edge paths**:
  - Cross-origin `POST` requests to LLM endpoints (Gemini, OpenAI, Anthropic) and `POST` requests to local Ollama (`http://localhost:11434/...`) remain unintercepted by `sw.js`.

#### Green — Implementation Changes
- Add the 6 newly imported modules to `PRECACHE_ASSETS` in `sw.js`.

---

### Phase 5: Manifest `#custom` Shortcut & PWA Audit (`STUDIO-5`)
**Target Sources**: `manifest.webmanifest`, `scripts/build-pwa.js`
**Target Tests**: `tests/pwa-package.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - `manifest.webmanifest` includes the `./index.html#custom` (**Custom Studio**) shortcut alongside `#horizon`, `#singularity`, `#voice`, and `./docs.html`.
  - `auditPwa()` passes and reports all 6 new modules inside `moduleGraph` and `sw.js` `PRECACHE_ASSETS`.
- **Sad / edge paths**:
  - `auditPwa()` rejects a `manifest.webmanifest` missing `#custom` in `shortcuts`.
  - `auditPwa()` rejects a `sw.js` missing `./src/custom-shader-studio.js` or `./src/shader-template.js` from `PRECACHE_ASSETS`.

#### Green — Implementation Changes
- Update `manifest.webmanifest` description and add the `./index.html#custom` shortcut.
- Update `auditPwa()` in `scripts/build-pwa.js` to require `#custom` in `requiredHashes`.

---

### Phase 6: Site Config, Docs, Privacy Policy & Workflow Sync (`STUDIO-6`)
**Target Sources**: `src/site-config.js`, `docs.html`, `privacy.html`, `.github/workflows/deploy-pages.yml.disabled`
**Target Tests**: `tests/site-config.test.js`, `tests/accessibility.test.js`, `tests/github-pages.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - `AVATAR_MODES` entry for `custom` reflects both web Custom Shader Studio and extension support.
  - `docs.html` documents the web Custom Shader Studio, template `.json`/`.frag` export/import, and `1`–`4` shortcuts on both web and extension.
  - `privacy.html` Section 3 discloses session-only in-memory API key handling on the web studio.
  - `deploy-pages.yml.disabled` runs `tests/shader-template.test.js`, `tests/custom-shader-studio.test.js`, `tests/avatar-settings.test.js`, `tests/custom-shader-validator.test.js`, `tests/shader-prompt.test.js`, and `tests/shader-llm-client.test.js` and type-checks the new `src/` modules.
- **Sad / edge paths**:
  - `.github/workflows/deploy-pages.yml.disabled` remains disabled (no active `deploy-pages.yml`), and `docs.html` contains no forbidden local-install strings.

#### Green — Implementation Changes
- Update `src/site-config.js`, `docs.html`, `privacy.html`, and `.github/workflows/deploy-pages.yml.disabled`.

---

### Phase 7: PWA Bundle Rebuild & Repo Docs Sync (`STUDIO-7`)
**Target Sources**: `dist/pwa/*`, `README.md`, `PRODUCT_VISION.md`
**Target Tests**: `tests/pwa-package.test.js`

#### Red — Tests to Write First
- Existing `auditPagesBundle()` assertion verifies `dist/pwa/` contains all newly precached modules with matching `CACHE_VERSION` and SHA-256 checksums in `dist/pwa/release-manifest.json`.

#### Green — Implementation Changes
- Run `./build-pwa.sh` (during implementation) to regenerate `sw.js` `CACHE_VERSION` and stage `dist/pwa/`.
- Update `README.md` and `PRODUCT_VISION.md` to document the web Custom Shader Studio and template export/import workflow.

---

## Files & Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `src/shader-template.js` | Create | Template `.json` builder/parser, slugifier, prompt formatters, WebKit-safe download helper |
| `src/custom-shader-studio.js` | Create | Dependency-injected Custom Studio controller |
| `styles/site.css` | Edit | Custom Studio styles, `.code-editor`, chips, `<details>`, `textarea`/`summary` focus |
| `index.html` | Edit | 4th `Custom` tab/panel, `#custom` hash & key `4`, `programs.custom` + `TEXTURE3` camera prep |
| `manifest.webmanifest` | Edit | Add `./index.html#custom` shortcut and updated description |
| `sw.js` | Edit | Precache 6 newly imported modules |
| `scripts/build-pwa.js` | Edit | Require `#custom` shortcut in `auditPwa()` |
| `src/site-config.js` | Edit | Update `AVATAR_MODES` `custom` summary |
| `docs.html` | Edit | Document web studio, template export/import, and `1–4` shortcuts |
| `privacy.html` | Edit | Disclose session-only in-memory web studio API keys |
| `.github/workflows/deploy-pages.yml.disabled` | Edit | Add new test suites and `deno check` modules |
| `README.md` | Edit | Document web Custom Shader Studio & template export |
| `PRODUCT_VISION.md` | Edit | Update Tier 1 PWA scope |
| `tests/shader-template.test.js` | Create | Unit tests for `src/shader-template.js` |
| `tests/custom-shader-studio.test.js` | Create | Unit tests for `src/custom-shader-studio.js` |
| `tests/shader-contract.test.js` | Edit | Contract checks for `Custom` tab & WebGL2 custom/cameraPrep parity |
| `tests/accessibility.test.js` | Edit | Accessibility checks for `#tab-custom`, `<textarea>` labels, & focus rules |
| `tests/pwa-package.test.js` | Edit | `#custom` shortcut and transitive module precache audit tests |
| `tests/pwa-service-worker.test.js` | Edit | Precache & LLM `POST`/cross-origin bypass tests |
| `tests/github-pages.test.js` | Edit | Workflow test & `deno check` coverage assertions |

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

### Manual End-to-End & Extension Round-Trip Checks

1. Run `./build-pwa.sh --serve --subpath Shader-Avatar-Manager`, open `http://localhost:8123/Shader-Avatar-Manager/#custom`, and verify switching via tab and key `4`.
2. Exercise the offline GLSL editor (**Apply GLSL**, syntax error retaining previous shader, **Copy Repair Prompt**, **Revert**, **Reset Starter**).
3. Exercise zero-key prompt copy (starter chip → **Copy AI Prompt** → paste fenced GLSL → **Apply GLSL**).
4. Exercise optional BYOK / local Ollama (**Test Connection** → **Generate Shader** → **Cancel**; confirm API key is absent from `localStorage`, `sessionStorage`, and exported `.json`).
5. Export `.json` template from `index.html`, import it in the Shader Avatar extension (**Import JSON**), and verify shader compilation, rendering, metadata, and `camera.enabled: false` default.
6. Verify **Blur Camera** hardware enforcement (`TEXTURE3`) with a custom shader declaring `u_cameraTex`, and verify no stale frame when stopping the camera.
7. Verify full offline functionality (after **Offline ready**) and 400% zoom reflow (`320px` width) with keyboard-only navigation.
