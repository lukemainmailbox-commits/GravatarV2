# Custom LLM-Generated GLSL Avatar Shader Plan

## Goal

Add a **Custom** avatar mode to the Shader Avatar browser extension where users enter a natural-language description of how they want to be represented online, send that description to an external LLM prompted to generate WebGL2 GLSL ES 3.00 fragment shader code, validate and compile it safely, and stream it live as their personal video-call avatar.

## Scope

### In Scope

- Adding a `"custom"` shader mode alongside `"voice"` and `"singularity"` across settings, the WebGL2 engine, the popup UI, options UI, content script, and `MAIN`-world media bridge.
- Prompt UI in the extension popup (third tab `Custom`) with description textarea, character cap, generation/cancel controls, status/error feedback, revert-to-previous shader, and a collapsible GLSL view/edit panel.
- External LLM client and prompt engineering layer (`src/llm/`) running in the MV3 background service worker (`extension/background.js`) so requests survive popup dismissal, with a clean provider-adapter interface.
- Static GLSL ES 3.00 pre-compile validation, real WebGL2 compilation in the UI preview, and an automatic compile-error repair loop (up to 2 retries sending `gl.getShaderInfoLog()` output back to the LLM) before promoting a shader to live video calls.
- Split extension storage to stay well under `chrome.storage.sync`'s 8 KB per-item quota and keep LLM API credentials strictly local and isolated from web pages and JSON exports.
- GPU fault resilience: atomic program hot-swap, built-in fallback starter shader, and `webglcontextlost` recovery back to `"voice"`.
- Updating build scripts (`scripts/build-extension.js`), privacy disclosures (`extension/options.html`, `store/PRIVACY_POLICY.md`, `store/privacy-policy.html`, `store/STORE_LISTING.md`), manifest optional host permissions, and Deno unit tests.

### Out of Scope

- Building or hosting a production backend proxy server, user accounts, or billing/quota infrastructure (the adapter interface will support plugging in a proxy URL later; MVP targets BYOK or a user-configured endpoint).
- Multi-pass FBO pipelines, custom vertex shaders, external texture uploads, or shader marketplace/sharing feeds.
- Adding custom LLM generation to the standalone `index.html` showcase page (`index.html` keeps its 5 built-in shaders).
- Prompt-driven custom uniform sliders (custom shaders reuse the existing shared audio gain/reactivity, camera layer, resolution, and FPS controls).

---

## Architecture & Key Technical Decisions

### 1. GLSL ES 3.00 Uniform Contract (`custom` shader)

- Reuses the shared `VERTEX_SHADER` (`gl_VertexID` fullscreen triangle).
- Standard uniforms bound automatically by `createAvatarEngine` (`src/avatar-engine.js`):
  - `u_resolution` (`vec2`)
  - `u_time` (`float`)
  - `u_angles` (`vec2` — orbit yaw, pitch)
  - `u_distance` (`float` — orbit zoom distance)
  - `u_audio` (`vec4` — `x: bass, y: mid, z: high, w: rms`)
  - `u_beatPulse` (`float` — transient onset impulse `0..1`)
  - `u_audioActive` (`float` — `0.0` idle, `1.0` live audio)
  - `u_audioReact` (`float` — reactivity multiplier)
  - `u_audioTex` (`sampler2D` — `512x2` `R8` texture: row `0` at `y = 0.25` is FFT spectrum, row `1` at `y = 0.75` is waveform)
- Output declaration: `out vec4 fragColor;`
- Unused uniforms are safely ignored by WebGL2 (`gl.getUniformLocation` returns `null`).
- A built-in `DEFAULT_CUSTOM_FRAGMENT_SHADER` fallback ensures selecting `"custom"` before generating—or encountering a compile error—always renders cleanly.

### 2. Split Storage Architecture (Quota & Security Boundary)

- **`shaderAvatarSettings`** (`storage.sync` + `storage.local`): remains compact (< 2 KB, safely under the 8,192-byte `chrome.storage.sync` per-item cap). Adds `shader: "custom"` and `custom: { prompt, title, updatedAt }` (prompt capped at e.g. 500 chars).
- **`shaderAvatarCustomShader`** (`storage.local` only): stores `{ glsl, previousGlsl, prompt, title, updatedAt, status }` (GLSL capped at e.g. 24 KB).
- **`shaderAvatarLlmConfig`** (`storage.local` only): stores `{ provider, endpointUrl, model, apiKey }`. **Never** synced to `storage.sync`, **never** included in exported profile JSON, and **never** forwarded to `content-script.js` or `MAIN`-world `page-bridge.js`.
- **`shaderAvatarCustomGenState`** (`storage.session` with `storage.local` fallback): tracks in-flight generation `{ status: "idle" | "generating" | "repairing" | "error", requestId, attempt, error }` so reopening the popup mid-request restores live progress.

### 3. Background Execution + UI GPU Validation Loop

- Extension popups unmount immediately when focus leaves; therefore LLM HTTP requests run in `extension/background.js` via `runtime.sendMessage` (`GENERATE_CUSTOM_SHADER`, `REPAIR_CUSTOM_SHADER`, `CANCEL_CUSTOM_SHADER`).
- Static validation runs in JS immediately after the LLM responds: strips markdown code fences, enforces size caps, verifies `#version 300 es`, `void main()`, and `out vec4 fragColor`, checks balanced braces/parens, and rejects `#extension` directives and unbounded `while` loops.
- Because Safari service workers lack WebGL2, real GPU compilation (`gl.compileShader` + `gl.linkProgram`) runs in the popup/options WebGL2 canvas (`engine.setCustomShader(candidateGlsl)`).
- **Preview-Before-Live Safeguard**: A candidate shader is compiled and rendered in the popup preview first. Only after compilation succeeds does the popup persist it to `shaderAvatarCustomShader` (triggering live broadcast to active call tabs). If compilation fails, the popup automatically calls `REPAIR_CUSTOM_SHADER` (up to 2 attempts) with the exact `gl.getShaderInfoLog()` output before surfacing an actionable error.

### 4. LLM Provider Adapter (`src/llm/shader-llm-client.js`)

- Clean transport interface `generateShader({ config, prompt, repairContext, signal })` supporting:
  - Direct BYOK providers (e.g., Gemini API, OpenAI-compatible Chat Completions, Anthropic Messages, or local Ollama/LM Studio endpoint) configured in `extension/options.html`.
  - Drop-in support for a hosted HTTPS proxy endpoint later without changing UI or engine code.
- `extension/manifest.json` uses `optional_host_permissions` requested on-demand (`permissions.request`) when the user saves an LLM provider, avoiding broad upfront network permissions for users who only use built-in shaders.

### 5. Content Script & Live Call Bridge Propagation

- `extension/content-script.js` (`ISOLATED` world) reads `shaderAvatarCustomShader` from `storage.local` alongside `shaderAvatarSettings`, forwards `{ glsl }` to `page-bridge.js` (`MAIN` world) over the existing authenticated `MessageChannel` / session token as `CUSTOM_SHADER_UPDATE`, and listens for `storage.onChanged` updates on both keys.
- `extension/page-bridge.js` never bundles `src/llm/*` and never makes network requests.

### 6. GPU Safety & Store Policy Compliance

- Zero `eval()` or `new Function()`—GLSL is compiled strictly through WebGL2 (`gl.shaderSource` / `gl.compileShader`), preserving `script-src 'self'` CSP and passing `auditExtensionForCws`.
- Atomic program hot-swap in `createAvatarEngine`: compile and link the new program before deleting the old one; keep the previous working program on failure.
- `webglcontextlost` listener on the avatar canvas: falls back to `"voice"` if a heavy custom shader triggers a GPU timeout/TDR.
- Transparently update privacy disclosures (`extension/options.html`, `store/PRIVACY_POLICY.md`, `store/privacy-policy.html`, `store/STORE_LISTING.md`) to document optional prompt transmission to the user's chosen LLM endpoint (text description only; zero camera, mic, or call data sent).

---

## Ordered Implementation Steps

1. **Define Custom Shader Contract & Static Validator**
   - Add `"custom"`, `DEFAULT_CUSTOM_CAMERA`, `DEFAULT_CUSTOM_FRAGMENT_SHADER`, and `AVATAR_SHADER_META.custom` to `src/shaders/avatar-shaders.js`.
   - Create `src/shaders/custom-shader-validator.js` (markdown fence extraction, size cap, `#version 300 es`, `void main()`, `out vec4` check, balanced delimiters, forbidden `#extension` / `while` loop checks).

2. **Extend Settings & Split Storage Helpers**
   - Update `src/avatar-settings.js`: allow `shader: "custom"`, add sanitized `custom: { prompt, title, updatedAt }` metadata (prompt trimmed and capped), and keep `parseAvatarSettings` / `serializeAvatarSettings` backward-compatible with v1 profiles (optionally supporting portable custom shader export/import without API keys).
   - Update `src/extension/webext-api.js`: add storage keys and helpers for `shaderAvatarCustomShader` (`storage.local`), `shaderAvatarLlmConfig` (`storage.local` only), and `shaderAvatarCustomGenState`, plus `requestLlmHostPermission(origin)`.

3. **Add Dynamic Custom Shader Support to WebGL2 Engine & Media Bridge**
   - Update `src/avatar-engine.js`: add `setCustomShader(glslSource)` returning `{ ok, error }`, atomic program compile/link/swap, cached uniform location lookup for custom programs, `customCam`/`customTarget` orbit & zoom support, `options.initialCustomShader`, and `webglcontextlost` fallback handling.
   - Update `src/avatar-media-bridge.js`, `src/extension/page-bridge-entry.js`, and `extension/content-script.js`: relay `CUSTOM_SHADER_UPDATE` over the authenticated `MessageChannel`, hot-swap active `videoSessions` live, and expose `lastShaderError` in `AvatarBridgeStatus`.

4. **Build Prompt Builder & External LLM Client**
   - Create `src/llm/shader-prompt.js`: system prompt specifying the exact GLSL ES 3.00 contract, audio-reactivity guidelines, bounded-loop performance rules, delimited `<avatar_description>` user prompt framing, and compile-error repair prompt template.
   - Create `src/llm/shader-llm-client.js`: provider adapters (Gemini, OpenAI-compatible, Anthropic, custom/proxy endpoint), timeout + `AbortController` cancellation, HTTP/rate-limit/auth error normalization, and response GLSL extraction.

5. **Wire Background Service Worker Orchestration**
   - Update `extension/background.js`: handle `GENERATE_CUSTOM_SHADER`, `REPAIR_CUSTOM_SHADER`, `CANCEL_CUSTOM_SHADER`, and `TEST_LLM_CONNECTION` messages, persist generation state so popup dismissal does not lose work, and run static validation before returning candidate GLSL.

6. **Build Popup Customizer UI & Options LLM Configuration**
   - Update `extension/popup.html`, `extension/popup.css`, and `src/extension/popup-controller.js`: add a 3rd `Custom` tab and panel (`#tab-custom`, `#panel-custom`), labeled description `<textarea>` (`#custom-prompt`) with character count, starter prompt chips, `Generate Avatar` / `Cancel` / `Revert` buttons, collapsible GLSL viewer/editor, live compile + up-to-2x auto-repair orchestration, preview-before-live promotion, and WCAG 2.2 AA accessibility (3-tab keyboard navigation, live status announcements, focus outlines).
   - Update `extension/options.html` and `extension/options.js`: add `"custom"` to `#options-shader`, add a **Custom Avatar LLM Setup** section (provider, endpoint, model, password-masked API key, host permission grant, Test Connection, Clear Key), and update privacy copy.

7. **Update Manifest, Build Scripts, Store Docs & Packages**
   - Update `extension/manifest.json` (`optional_host_permissions`, metadata within CWS 75 / 132 char limits).
   - Update `scripts/build-extension.js`: add `src/shaders/custom-shader-validator.js` to `PAGE_BRIDGE_GRAPH` (keeping `src/llm/*` strictly out of `page-bridge.js`) and sync new `src/llm/*` and `src/shaders/*` modules into `LIB_FILES`.
   - Update `store/PRIVACY_POLICY.md`, `store/privacy-policy.html`, and `store/STORE_LISTING.md` to accurately disclose optional LLM prompt transmission.
   - Rebuild Chrome (`scripts/build-extension.js`, `scripts/package-cws.js`) and Safari (`scripts/build-safari.js`) bundles.

8. **Write Unit Tests (Happy & Sad Paths)**
   - Add new test suites and update existing tests covering all added and modified behavior.

---

## Files / Areas Likely to Be Touched

- **New files**:
  - `src/shaders/custom-shader-validator.js`
  - `src/llm/shader-prompt.js`
  - `src/llm/shader-llm-client.js`
  - `tests/custom-shader-validator.test.js`
  - `tests/shader-prompt.test.js`
  - `tests/shader-llm-client.test.js`
- **Modified files**:
  - `src/shaders/avatar-shaders.js`
  - `src/avatar-settings.js`
  - `src/avatar-engine.js`
  - `src/avatar-media-bridge.js`
  - `src/extension/webext-api.js`
  - `src/extension/page-bridge-entry.js`
  - `src/extension/popup-controller.js`
  - `extension/manifest.json`
  - `extension/background.js`
  - `extension/content-script.js`
  - `extension/popup.html`, `extension/popup.css`
  - `extension/options.html`, `extension/options.js`
  - `scripts/build-extension.js` (and regenerated `extension/page-bridge.js`, `extension/lib/*`, `dist/cws/*`, `dist/safari/*`)
  - `store/PRIVACY_POLICY.md`, `store/privacy-policy.html`, `store/STORE_LISTING.md`
  - Existing tests: `tests/avatar-settings.test.js`, `tests/avatar-engine.test.js`, `tests/avatar-media-bridge.test.js`, `tests/webext-api.test.js`, `tests/content-script.test.js`, `tests/popup-controller.test.js`, `tests/extension-package.test.js`, `tests/accessibility.test.js`, `tests/cws-package.test.js`, `tests/safari-extension.test.js`

---

## Verification

### Automated Unit Tests (for Luke to run manually with `deno test --allow-read`)

- `tests/custom-shader-validator.test.js`: valid GLSL ES 3.00 extraction from markdown fences; rejection of missing `#version 300 es`, unbalanced braces/parens, `#extension`, unbounded `while` loops, oversized sources, and empty responses.
- `tests/shader-prompt.test.js`: required uniform contract in system prompt, `<avatar_description>` delimiting, and repair prompt inclusion of broken source + compiler log.
- `tests/shader-llm-client.test.js`: mocked `fetch` for happy paths per provider, 401/429/500/network errors, malformed JSON, empty output, and `AbortController` cancellation/timeout.
- `tests/avatar-settings.test.js` & `tests/webext-api.test.js`: `"custom"` sanitization, prompt truncation, split `storage.local` storage for GLSL & API keys, and verification that API keys never leak into `storage.sync` or exported JSON.
- `tests/avatar-engine.test.js` & `tests/avatar-media-bridge.test.js`: `setCustomShader` atomic swap, compile failure keeping previous program, `webglcontextlost` fallback to `"voice"`, and live `CUSTOM_SHADER_UPDATE` propagation.
- `tests/popup-controller.test.js`, `tests/extension-package.test.js`, `tests/accessibility.test.js`: 3-tab WCAG 2.2 AA structure & labels, generate/cancel/repair/revert flows, `page-bridge.js` excluding LLM client code, and CWS security audit pass.

### Build & Packaging Checks

- `deno run --allow-read --allow-write scripts/build-extension.js`
- `deno run --allow-read --allow-write scripts/package-cws.js`
- `deno run --allow-read --allow-write --allow-run scripts/build-safari.js --no-xcode`

### Manual Browser Checks

- Load the unpacked extension in Chrome (and Safari Web Extension if targeting macOS), configure an LLM provider and key in `options.html`, and grant the optional host permission.
- Enter a description in Popup → **Custom** tab → click **Generate Avatar**; confirm progress survives closing and reopening the popup.
- Verify the compiled preview animates smoothly with **Test Mic** (audio reactivity) and **Test Camera** (camera layer compositing).
- Test invalid/broken GLSL to confirm the automatic repair loop and safe fallback on hard failure.
- Join a browser video call (e.g., Google Meet / Jitsi / WebRTC test page), switch between Voice Orb, Singularity, and Custom mid-call, and confirm smooth hot-swap without dropping the WebRTC track.

---

## Open Decisions to Confirm Before Implementation

1. **LLM Hosting Model**: Should MVP use BYOK (user enters their API key in `options.html`, plus optional local Ollama/OpenAI-compatible endpoint) or target a hosted proxy API?
2. **Default Provider(s)**: Which LLM provider(s) should be supported first (e.g., Gemini API, OpenAI, Anthropic, or generic OpenAI-compatible)?
3. **Manual GLSL Inspection/Editing**: Should the **Custom** tab include a collapsible "View / Edit GLSL" section, or keep raw shader code hidden?
