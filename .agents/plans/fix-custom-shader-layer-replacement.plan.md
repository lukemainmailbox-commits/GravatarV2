# Fix Custom Shader Layer Replacement (Single-Layer Enforcement) Plan

## Goal

Diagnose why newly generated custom shaders can appear layered on top of a previous custom avatar instead of completely replacing it, and enforce a strict single-shader-layer invariant across the WebGL2 engine, custom GLSL validator and system prompt, extension media bridge, and custom shader studio UI so each new custom avatar completely replaces the sole shader layer applied over the user's raw camera data.

## Diagnostic & Root-Cause Analysis

Auditing the full custom-shader generation, storage, rendering, and extension-injection pipeline uncovered three concrete mechanisms that can stack a new custom avatar on top of a previous one, plus one statelessness confirmation worth double-checking during live reproduction:

1. **Extension-over-Sandbox Double Interception (`extension/manifest.json`, `src/extension/page-bridge-entry.js`, `src/avatar-media-bridge.js`, `index.html`, `src/camera-capture.js`, `src/audio-capture.js`)**:
   - `extension/manifest.json` injects `page-bridge.js` into all `https://*/*`, `http://localhost/*`, and `http://127.0.0.1/*` pages.
   - When the extension is enabled with its default `interceptMode: "replace"` and the user opens the Live Demo / PWA (`index.html` on `localhost` or HTTPS) with Camera enabled, `page-bridge.js` intercepts `index.html`'s `getUserMedia` call and feeds the extension's already-shaded avatar stream (containing the extension's active custom shader or built-in avatar) into `index.html` as `u_cameraTex`. `index.html`'s `AvatarEngine` then renders its newly generated custom shader on top of that already-shaded stream — visually stacking two shader layers.
   - In addition, `index.html`'s `populateCameraDropdown()` / `populateDeviceDropdown()` and `src/camera-capture.js`'s `refreshDevices()` / `src/audio-capture.js`'s `refreshDevices()` do not filter out `shader-avatar-cam` or `shader-avatar-mic` (unlike `src/extension/popup-controller.js`), allowing recursive selection of the virtual avatar camera or microphone even in `virtual-device` mode.
2. **Uncleared Offscreen FBO (`shaderLayerTarget.fbo`) + Permitted `discard;` in Custom GLSL (`src/avatar-engine.js`, `src/shaders/custom-shader-validator.js`, `src/llm/shader-prompt.js`)**:
   - In `src/avatar-engine.js`, `shaderLayerTarget.fbo` (used whenever `usePostComposite` is `true` — i.e., camera active and the custom shader does not declare/reference `u_cameraTex`, including `DEFAULT_CUSTOM_FRAGMENT_SHADER` or LLM shaders that omit or dead-strip `u_cameraTex`) is never cleared before drawing in `renderFrame()`, and neither `shaderLayerTarget.fbo` nor `cameraInputTarget.fbo` is cleared inside `setCustomShader()` when swapping shader programs.
   - `validateCustomGlsl()` in `src/shaders/custom-shader-validator.js` does not reject `discard;` statements, and `SHADER_SYSTEM_PROMPT` does not list `discard` as forbidden even though it asks for "clean transparent negative space (`layerAlpha = 0.0`)". Any `discard;` fragment leaves the previous custom shader's pixels permanently trapped inside `shaderLayerTarget.fbo`, compositing the new avatar directly over the old avatar.
   - `setCustomShader()` also preserves stale `customCam` / `customTarget` orbit angles from the previous custom shader instead of resetting to `DEFAULT_CUSTOM_CAMERA`, and `renderFrame()` never explicitly disables `gl.BLEND`.
3. **Duplicate Candidate Promotion & Stale Request Races (`src/custom-shader-panel.js`, `src/extension/popup-controller.js`, `extension/background.js`)**:
   - In the extension popup, `extension/background.js` both persists `customGenState = { status: "ready", requestId, candidateGlsl }` and resolves `sendMessage` with `{ ok: true, glsl, refinedPrompt, requestId }`.
   - Both `subscribeCustomGenStateChanges` in `src/extension/popup-controller.js` (without `refinedPrompt`) and the `generateBtn` click handler in `src/custom-shader-panel.js` call `compileAndPromoteCandidate()` for the same `requestId`, and `compileAndPromoteCandidate()` lacks an in-flight / superseded `requestId` guard (and `generateBtn` never checks `promotedRequestId`). This causes duplicate compile/save cycles and can trigger competing repair loops or allow stale `storage.session` candidates to overwrite newer generations.
   - `resetGlslBtn` ("Reset Starter") in `src/custom-shader-panel.js` resets `record.glsl` without invoking `onShaderActivated`, leaving stale `settings.custom` metadata (`prompt`, `title`, `updatedAt`).
4. **LLM Request Statelessness Confirmation (Worth Checking Live)**:
   - Confirmed in `src/llm/shader-llm-client.js` that generation sends stateless single-turn requests (no chat history and no `previousGlsl` sent during generation; `previousGlsl` is only used by the explicit Revert button).
   - During Step 0 reproduction, still confirm `#custom-prompt` does not contain leftover text from a prior request, inspect `#custom-glsl-editor` for `discard;` or combined objects in the generated shader, and check `window.__SHADER_AVATAR_BRIDGE_INSTALLED__` on `index.html`.

## Scope

### In Scope

- **Step 0 live diagnostic checklist** to confirm which symptom(s) reproduce in Luke's session.
- **`src/avatar-engine.js`**:
  - Clear `shaderLayerTarget.fbo` to `(0, 0, 0, 0)` before every `usePostComposite` draw pass in `renderFrame()`.
  - Ensure `gl.disable(gl.BLEND)` (guarded for minimal test mocks) before drawing so blending cannot accumulate across frames.
  - Inside `setCustomShader()` on successful program swap: clear both `shaderLayerTarget.fbo` and `cameraInputTarget.fbo` (restoring framebuffer binding to `null`), and reset `customCam` and `customTarget` to `DEFAULT_CUSTOM_CAMERA`.
- **`src/shaders/custom-shader-validator.js`**:
  - Reject `discard;` statements (`/\bdiscard\s*;/`) in `validateCustomGlsl()` after comment stripping, with a clear actionable error message guiding repair to write opaque `fragColor = vec4(..., 1.0)`.
- **`src/llm/shader-prompt.js`**:
  - Add `discard` to the `FORBIDDEN` list in Section 4 of `SHADER_SYSTEM_PROMPT` while staying strictly within the `< 6800` char budget (`6686 + 9 = 6695 < 6800`) and preserving all existing single-occurrence and contract assertions.
- **`index.html`, `src/avatar-media-bridge.js`, `src/camera-capture.js`, `src/audio-capture.js`**:
  - Mark `index.html` with `<html lang="en" data-shader-avatar-app="true">` and `<meta name="shader-avatar-sandbox" content="true" />`.
  - Add a live `isSandboxDocument(doc)` check directly inside `src/avatar-media-bridge.js` evaluated in `getUserMedia()` and `enumerateDevices()` (so `document_start` injection still detects the parsed DOM) that bypasses interception and virtual-device injection on Shader Avatar's own sandbox pages.
  - Filter out `shader-avatar-cam` in `src/camera-capture.js` (and `index.html`'s `populateCameraDropdown()`) and `shader-avatar-mic` in `src/audio-capture.js` (and `index.html`'s `populateDeviceDropdown()`) so virtual devices can never be selected as physical inputs.
- **`src/custom-shader-panel.js`**:
  - Deduplicate `compileAndPromoteCandidate()` using `activeRequestId`, `inFlightPromotionRequestId`, and `promotedRequestId` so each `requestId` promotes at most once and superseded requests cannot overwrite newer ones.
  - Invoke `onShaderActivated` with cleared metadata on `resetGlslBtn` ("Reset Starter").
- **Build sync & unit tests**:
  - Rebuild the extension bundle (`./build-extension.sh extension`) to sync `extension/page-bridge.js` and `extension/lib/*`, and update `sw.js` via `./build-pwa.sh` if needed.
  - Add deterministic unit tests in `tests/avatar-engine.test.js`, `tests/custom-shader-validator.test.js`, `tests/shader-prompt.test.js`, `tests/avatar-media-bridge.test.js`, `tests/camera-capture.test.js`, `tests/audio-capture.test.js`, and `tests/custom-shader-panel.test.js`.

### Out of Scope

- Changing `previousGlsl` rollback / Revert button behavior (Revert intentionally swaps back to the single prior shader — never layering it).
- Multi-layer shader compositing features (explicitly contrary to the single-shader-layer invariant).
- Changing LLM provider request payloads, temperatures, or token limits in `src/llm/shader-llm-client.js`.
- Auto-clearing `#custom-prompt` after generation (keep the user's prompt text editable unless explicitly changed later).
- Running unit tests automatically during implementation (Luke runs tests manually per Coding Harness).

## Edge Cases & Pitfalls to Account For

1. **Existing `clearCalls` expectations in `tests/avatar-engine.test.js`**: Existing assertions on `env.clearCalls.length` (lines 738, 756, 1232, 1289) are all for `enabled: false` (default framebuffer `fbo === null`). Clearing offscreen FBOs (`fbo !== null`) on `usePostComposite` and inside `setCustomShader()` preserves all existing `enabled: false` `clearCalls` expectations.
2. **`document_start` injection timing**: `extension/page-bridge.js` runs at `document_start` before `<html>` attributes or `<meta>` tags exist. `isSandboxDocument(doc)` **must** be evaluated lazily at `getUserMedia()` and `enumerateDevices()` call time (never cached as `false` when `bootPageBridge` runs), and must stay safe when `doc` is `null` or a minimal test mock without `querySelector` / `documentElement`.
3. **GLSL comment-only `discard;`**: Comments such as `// discard;` or `/* discard; */` and identifiers containing `discard` (e.g., `discardFlag`) must **not** be rejected by `validateCustomGlsl()`. The `/\bdiscard\s*;/` check must run on `stripped` (after `stripGlslComments()`).
4. **System prompt character budgets**: `SHADER_SYSTEM_PROMPT.length` must stay `< 6800` (currently `6686`, leaving `114` chars of headroom; adding `discard, ` uses `9` chars -> `6695`) and `PROMPT_REFINEMENT_SYSTEM_PROMPT.length` must stay `< 2500` (currently `2403`).
5. **`extension/page-bridge.js` bundle hygiene**: `tests/extension-package.test.js` enforces that `extension/page-bridge.js` does not bundle unused `src/llm/*`, `src/audio-capture.js`, or `src/custom-shader-panel.js` modules. `isSandboxDocument` and the virtual-device check must live directly inside `src/avatar-media-bridge.js` with zero new imports.
6. **Optional GL mock methods**: Guard `gl.clearColor`, `gl.clear`, and `gl.disable` checks so minimal WebGL2 mocks in unit tests never throw when those optional methods are absent.
7. **Concurrent / stale promotion races**: Ensure `compileAndPromoteCandidate()` guards against promoting an already-promoted `requestId`, an already-in-flight `requestId`, or a superseded request when a newer `activeRequestId` has started (including during async `requestRepair` or `saveRecord` awaits).

## Ordered Implementation Steps

1. **Step 0 — Diagnose & Reproduce in Live Session**:
   - Reproduce generating Custom Avatar A followed by Custom Avatar B with Camera ON in both the extension popup + call tab and `index.html`.
   - In DevTools on `index.html`, inspect `window.__SHADER_AVATAR_BRIDGE_INSTALLED__` to confirm whether `page-bridge.js` is intercepting the sandbox camera stream.
   - Inspect `#custom-prompt` to confirm prior prompt text was not appended, and inspect `#custom-glsl-editor` to check whether generated GLSL contains `discard;` or combined objects.
   - Record which cause(s) fire before modifying code.
2. **Step 1 — WebGL2 Single-Layer FBO Clearing, Blend Disable & Camera Reset (`src/avatar-engine.js`)**:
   - Add a small helper to clear an offscreen FBO to `(0, 0, 0, 0)` (guarded on `gl.clearColor` and `gl.clear`).
   - In `renderFrame()`, guard-call `gl.disable(gl.BLEND)` before drawing and clear `shaderLayerTarget.fbo` to `(0, 0, 0, 0)` immediately before every `usePostComposite` draw pass.
   - In `setCustomShader()`, on successful program swap (both custom GLSL and empty/default reset), clear both `shaderLayerTarget.fbo` and `cameraInputTarget.fbo`, restore framebuffer binding to `null`, and reset `customCam` and `customTarget` to `DEFAULT_CUSTOM_CAMERA`.
3. **Step 2 — Reject `discard;` in Validator & Forbid in System Prompt (`src/shaders/custom-shader-validator.js`, `src/llm/shader-prompt.js`)**:
   - In `validateCustomGlsl()`, after `stripGlslComments()`, reject `/\bdiscard\s*;/` with a concise error explaining that `discard;` is forbidden and directing the shader/repair to write opaque `fragColor = vec4(..., 1.0)`.
   - In Section 4 (`FORBIDDEN:`) of `SHADER_SYSTEM_PROMPT`, add `discard` while staying strictly `< 6800` chars and preserving all existing contract tokens and single-occurrence invariants.
4. **Step 3 — Prevent Extension-Over-Sandbox Double Interception & Virtual Device Feedback (`index.html`, `src/avatar-media-bridge.js`, `src/camera-capture.js`, `src/audio-capture.js`)**:
   - Add `data-shader-avatar-app="true"` on `<html>` and `<meta name="shader-avatar-sandbox" content="true" />` in `index.html`.
   - Add `isSandboxDocument(doc)` directly inside `src/avatar-media-bridge.js` (checking `doc?.documentElement?.getAttribute?.("data-shader-avatar-app") === "true"` or `doc?.querySelector?.('meta[name="shader-avatar-sandbox"][content="true"]')`) and evaluate it dynamically at `getUserMedia()` and `enumerateDevices()` call time to pass through raw media and omit virtual devices on sandbox pages.
   - Filter out `shader-avatar-cam` in `src/camera-capture.js` and `index.html`'s `populateCameraDropdown()`, and filter out `shader-avatar-mic` in `src/audio-capture.js` and `index.html`'s `populateDeviceDropdown()`.
5. **Step 4 — Deduplicate Candidate Promotion & Sync Reset Metadata (`src/custom-shader-panel.js`)**:
   - Track `activeRequestId` and `inFlightPromotionRequestId` alongside `promotedRequestId` so `compileAndPromoteCandidate()` skips already-promoted, in-flight, or superseded `requestId`s (including after async `requestRepair` / `saveRecord` awaits), and ensure the `generateBtn` handler also checks `promotedRequestId`.
   - In `resetGlslBtn` ("Reset Starter"), call `onShaderActivated` with cleared metadata (`prompt: ""`, `title: ""`, `updatedAt: now`, `glsl: ""` or starter GLSL as expected by callers) so `settings.custom` does not retain stale prompt/title metadata.
6. **Step 5 — Sync Extension / PWA Builds & Run Static Checks**:
   - Run `./build-extension.sh extension` to update `extension/page-bridge.js` and `extension/lib/*`.
   - Run `./build-pwa.sh` (without `--serve`) if `sw.js` precache hash needs updating for `index.html` / `src/*` changes.
   - Run `deno check`, `deno lint`, and `deno fmt --check` across all modified files.
7. **Step 6 — Write Unit Tests for Luke to Run Manually**:
   - Add deterministic happy-path and sad-path unit tests across the affected test files listed below.
   - Do **not** run unit tests automatically; report all modified test files and exact commands for Luke to run manually.

## Files & Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `src/avatar-engine.js` | Edit | Clear `shaderLayerTarget.fbo` before `usePostComposite` draws, disable `gl.BLEND`, clear both offscreen FBOs and reset `customCam`/`customTarget` in `setCustomShader()` |
| `src/shaders/custom-shader-validator.js` | Edit | Reject `discard;` statements after comment stripping with actionable opaque-output error |
| `src/llm/shader-prompt.js` | Edit | Add `discard` to `SHADER_SYSTEM_PROMPT` Section 4 `FORBIDDEN` list within `< 6800` char budget |
| `index.html` | Edit | Add sandbox markers (`data-shader-avatar-app="true"` + `<meta name="shader-avatar-sandbox" content="true" />`) and filter virtual devices from dropdowns |
| `src/avatar-media-bridge.js` | Edit | Add lazy `isSandboxDocument(doc)` bypass in `getUserMedia()` and `enumerateDevices()` |
| `src/camera-capture.js` | Edit | Filter out `shader-avatar-cam` in `refreshDevices()` |
| `src/audio-capture.js` | Edit | Filter out `shader-avatar-mic` in `refreshDevices()` |
| `src/custom-shader-panel.js` | Edit | Guard `compileAndPromoteCandidate()` against duplicate/in-flight/superseded `requestId`s and invoke `onShaderActivated` with cleared metadata on `resetGlslBtn` |
| `extension/page-bridge.js`, `extension/lib/*` | Rebuild | Synced extension bundle generated by `./build-extension.sh extension` |
| `sw.js` | Rebuild (if changed) | Updated precache hash via `./build-pwa.sh` |
| `tests/avatar-engine.test.js` | Edit | Tests for offscreen FBO clearing, `gl.BLEND` disabling, and camera reset on `setCustomShader()` |
| `tests/custom-shader-validator.test.js` | Edit | Tests rejecting `discard;` while allowing comments/identifiers containing `discard` |
| `tests/shader-prompt.test.js` | Edit | Tests asserting `discard` is forbidden and `< 6800` char budget holds |
| `tests/avatar-media-bridge.test.js` | Edit | Tests for lazy `isSandboxDocument(doc)` bypass in `getUserMedia()` / `enumerateDevices()` |
| `tests/camera-capture.test.js` | Edit | Tests filtering `shader-avatar-cam` from `refreshDevices()` |
| `tests/audio-capture.test.js` | Edit | Tests filtering `shader-avatar-mic` from `refreshDevices()` |
| `tests/custom-shader-panel.test.js` | Edit | Tests deduplicating candidate promotion, blocking superseded `requestId`s, and clearing metadata on `resetGlslBtn` |

## Verification

### Static Checks (during implementation)

```bash
./build-extension.sh extension
deno check src/avatar-engine.js src/shaders/custom-shader-validator.js src/llm/shader-prompt.js src/avatar-media-bridge.js src/camera-capture.js src/audio-capture.js src/custom-shader-panel.js
deno lint src/avatar-engine.js src/shaders/custom-shader-validator.js src/llm/shader-prompt.js src/avatar-media-bridge.js src/camera-capture.js src/audio-capture.js src/custom-shader-panel.js tests/avatar-engine.test.js tests/custom-shader-validator.test.js tests/shader-prompt.test.js tests/avatar-media-bridge.test.js tests/camera-capture.test.js tests/audio-capture.test.js tests/custom-shader-panel.test.js
deno fmt --check src/avatar-engine.js src/shaders/custom-shader-validator.js src/llm/shader-prompt.js src/avatar-media-bridge.js src/camera-capture.js src/audio-capture.js src/custom-shader-panel.js tests/avatar-engine.test.js tests/custom-shader-validator.test.js tests/shader-prompt.test.js tests/avatar-media-bridge.test.js tests/camera-capture.test.js tests/audio-capture.test.js tests/custom-shader-panel.test.js
```

### Automated Unit Tests (run manually by Luke)

```bash
./test.sh --check tests/avatar-engine.test.js tests/custom-shader-validator.test.js tests/shader-prompt.test.js tests/avatar-media-bridge.test.js tests/camera-capture.test.js tests/audio-capture.test.js tests/custom-shader-panel.test.js tests/extension-package.test.js tests/src-jsdoc-contract.test.js
```

Full suite:

```bash
./test.sh --check
```

### Manual Browser / Visual Checks

1. **Extension popup + live call tab**: With Camera ON, generate Custom Avatar A, then generate Custom Avatar B. Confirm Avatar B completely replaces Avatar A over the raw (or privacy-blurred) camera feed with zero ghosting, leftover silhouettes, or stacked layers, and orbit/camera angle resets cleanly to default.
2. **Live Demo / PWA (`index.html`) with extension installed & enabled**: Open `index.html` while the extension is active (`interceptMode: "replace"`), enable Camera, and confirm `index.html` receives the raw webcam feed (not the extension's avatar output) and `shader-avatar-cam` / `shader-avatar-mic` do not appear in the sandbox dropdowns. Generate Custom Avatar A then Custom Avatar B and verify single-layer replacement.
3. **Manual GLSL `discard;` rejection**: Open **View / Edit GLSL**, paste a shader containing `discard;`, click **Apply GLSL**, and verify the validator rejects it with a clear message instructing opaque `fragColor = vec4(..., 1.0)` output while preserving the currently working shader.
4. **Reset Starter & Revert**: After generating Custom Avatar B, click **Reset Starter** and verify the starter crystal replaces it cleanly and stale prompt/title metadata is cleared; regenerate and click **Revert** to confirm single-shader rollback swaps cleanly without stacking.
