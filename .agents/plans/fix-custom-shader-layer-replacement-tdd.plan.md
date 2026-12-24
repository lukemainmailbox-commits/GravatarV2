# Fix Custom Shader Layer Replacement (Single-Layer Enforcement) — TDD Implementation Plan

> Specification / natural language plan: [fix-custom-shader-layer-replacement.plan.md](./fix-custom-shader-layer-replacement.plan.md)

## Goal

Implement [fix-custom-shader-layer-replacement.plan.md](./fix-custom-shader-layer-replacement.plan.md) using strict **Red -> Green -> Refactor** TDD to enforce a single shader layer across the WebGL2 engine, GLSL validator and system prompt, extension media bridge, and custom shader panel so every newly generated custom avatar completely replaces the previous one over the user's raw camera data.

## Scope

### In Scope

- `src/avatar-engine.js` & `tests/avatar-engine.test.js`
- `src/shaders/custom-shader-validator.js` & `tests/custom-shader-validator.test.js`
- `src/llm/shader-prompt.js` & `tests/shader-prompt.test.js`
- `index.html`, `src/avatar-media-bridge.js`, `src/camera-capture.js`, `src/audio-capture.js` & `tests/avatar-media-bridge.test.js`, `tests/camera-capture.test.js`, `tests/audio-capture.test.js`
- `src/custom-shader-panel.js` & `tests/custom-shader-panel.test.js`
- Extension bundle rebuild (`./build-extension.sh extension`), PWA cache sync (`./build-pwa.sh` if needed), static checks, and contract tests (`tests/extension-package.test.js`, `tests/src-jsdoc-contract.test.js`).

### Out of Scope

- Changing `previousGlsl` / Revert rollback semantics.
- Multi-layer shader compositing.
- Modifying `src/llm/shader-llm-client.js` request payloads, temperatures, or token limits.
- Auto-clearing `#custom-prompt` after generation.
- Running unit tests automatically (Luke runs tests manually per Coding Harness).

---

## Requirements Traceability Matrix

| ID | Requirement / Behavior | TDD Phase | Source File(s) | Target Test File(s) |
| --- | --- | --- | --- | --- |
| `SLR-1` | Clear `shaderLayerTarget.fbo` to `(0, 0, 0, 0)` before `usePostComposite` draws, guard-call `gl.disable(gl.BLEND)`, clear both `shaderLayerTarget.fbo` and `cameraInputTarget.fbo` (restoring framebuffer binding to `null`), and reset `customCam`/`customTarget` to `DEFAULT_CUSTOM_CAMERA` on `setCustomShader()` | Phase 1 | `src/avatar-engine.js` | `tests/avatar-engine.test.js` |
| `SLR-2` | Reject `discard;` statements in `validateCustomGlsl()` after comment stripping (allowing comments/identifiers containing `discard`) and add `discard` to `SHADER_SYSTEM_PROMPT` Section 4 `FORBIDDEN` list within `< 6800` char budget | Phase 2 | `src/shaders/custom-shader-validator.js`, `src/llm/shader-prompt.js` | `tests/custom-shader-validator.test.js`, `tests/shader-prompt.test.js` |
| `SLR-3` | Mark `index.html` as a sandbox document, add lazy `isSandboxDocument(doc)` bypass in `src/avatar-media-bridge.js` for `getUserMedia()` and `enumerateDevices()`, and filter virtual devices (`shader-avatar-cam`, `shader-avatar-mic`) in `src/camera-capture.js`, `src/audio-capture.js`, and `index.html` | Phase 3 | `index.html`, `src/avatar-media-bridge.js`, `src/camera-capture.js`, `src/audio-capture.js` | `tests/avatar-media-bridge.test.js`, `tests/camera-capture.test.js`, `tests/audio-capture.test.js` |
| `SLR-4` | Deduplicate `compileAndPromoteCandidate()` across direct message response and `storage.onChanged` notifications using `activeRequestId`, `inFlightPromotionRequestId`, and `promotedRequestId` guards, and invoke `onShaderActivated` with cleared metadata on `resetGlslBtn` | Phase 4 | `src/custom-shader-panel.js` | `tests/custom-shader-panel.test.js` |
| `SLR-5` | Rebuild extension bundle (`./build-extension.sh extension`), update PWA cache if changed (`./build-pwa.sh`), run static type/lint/format checks, and preserve bundle hygiene & JSDoc contracts | Phase 5 | `extension/page-bridge.js`, `extension/lib/*`, `sw.js` | `tests/extension-package.test.js`, `tests/src-jsdoc-contract.test.js` |

---

## TDD Workflow & Harness Rules

1. **Red**: Write failing deterministic `Deno.test` assertions for each phase before editing the corresponding production module.
2. **Green**: Make the smallest clean production change needed to satisfy the phase's tests while preserving all existing behavior and invariants.
3. **Refactor**: Reuse existing helpers, keep comments minimal and concise (no file header comments), and keep prompt strings within budget.
4. **Manual Test Execution**: Per Luke's Coding Harness, do **not** run `deno test` or `./test.sh`; report all modified test files and exact commands for Luke to run manually.

---

## Ordered Phased TDD Implementation Steps

### Phase 1: WebGL2 Single-Layer FBO Clearing, Blend Disable & Camera Reset (`SLR-1`)

**Target Source**: `src/avatar-engine.js`
**Target Tests**: `tests/avatar-engine.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `renderFrame()` in `usePostComposite` mode binds `shaderLayerTarget.fbo`, clears it to `[0, 0, 0, 0]` with `COLOR_BUFFER_BIT` before drawing, and disables `gl.BLEND`.
  - Assert `setCustomShader(validGlsl)` clears both `shaderLayerTarget.fbo` and `cameraInputTarget.fbo` to `[0, 0, 0, 0]`, restores framebuffer binding to `null`, and resets `customCam` / `customTarget` orbit angles and distance to `DEFAULT_CUSTOM_CAMERA` (verified by rendering after calling `orbitBy` / `zoomBy`).
  - Assert `setCustomShader("")` (resetting to starter crystal shader) also clears both offscreen FBOs and resets `customCam` / `customTarget`.
- **Sad / boundary / regression paths**:
  - Assert a failing `setCustomShader(invalidGlsl)` preserves the previously active program, does **not** clear the working FBOs, and does **not** reset `customCam` / `customTarget`.
  - Assert minimal WebGL2 mocks lacking `gl.disable`, `gl.clearColor`, or `gl.clear` do not throw.
  - Assert all existing `enabled: false` `env.clearCalls` assertions in `tests/avatar-engine.test.js` (checking `fbo === null`) continue to pass unchanged.

#### Green — Implementation Changes
- Add a concise `clearTargetFbo(fbo)` helper guarded on `gl.clearColor` and `gl.clear`.
- In `renderFrame()`, call `if (typeof gl.disable === "function") gl.disable(gl.BLEND);` before drawing and clear `shaderLayerTarget.fbo` immediately before drawing in `usePostComposite` mode.
- In `setCustomShader()`, on successful program swap, clear both `shaderLayerTarget.fbo` and `cameraInputTarget.fbo`, rebind `null`, and reset `customCam` and `customTarget` from `DEFAULT_CUSTOM_CAMERA`.

---

### Phase 2: Reject `discard;` in Validator & Forbid in System Prompt (`SLR-2`)

**Target Source**: `src/shaders/custom-shader-validator.js`, `src/llm/shader-prompt.js`
**Target Tests**: `tests/custom-shader-validator.test.js`, `tests/shader-prompt.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `validateCustomGlsl()` rejects valid-looking GLSL containing `discard;` (including whitespace variations like `discard ;`) with an actionable error mentioning `discard` and opaque `fragColor = vec4(..., 1.0)`.
  - Assert `SHADER_SYSTEM_PROMPT` includes `discard` in the Section 4 `FORBIDDEN:` line.
- **Sad / boundary / regression paths**:
  - Assert `validateCustomGlsl()` **accepts** shaders where `discard;` only appears inside `// line comments` or `/* block comments */`.
  - Assert `validateCustomGlsl()` **accepts** shaders with identifiers containing `discard` (e.g., `float discardThreshold = 0.1;`).
  - Assert `SHADER_SYSTEM_PROMPT.length < 6800` and all existing single-occurrence invariants (`0.28..0.42`, `VP8/VP9/H.264`, `complete screen takeover`) and contract tests still pass.

#### Green — Implementation Changes
- In `src/shaders/custom-shader-validator.js`, after `stripGlslComments(glsl)`, add a check for `/\bdiscard\s*;/` returning `{ ok: false, error: "..." }`.
- In `src/llm/shader-prompt.js`, add `discard` to the `FORBIDDEN:` bullet in Section 4 of `SHADER_SYSTEM_PROMPT`.

---

### Phase 3: Prevent Extension-Over-Sandbox Double Interception & Virtual Device Feedback (`SLR-3`)

**Target Source**: `index.html`, `src/avatar-media-bridge.js`, `src/camera-capture.js`, `src/audio-capture.js`
**Target Tests**: `tests/avatar-media-bridge.test.js`, `tests/camera-capture.test.js`, `tests/audio-capture.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `createAvatarMediaBridge` bypasses interception in `getUserMedia()` (calling raw `mediaDevices.getUserMedia` directly) and omits virtual devices in `enumerateDevices()` when `doc` matches either `data-shader-avatar-app="true"` on `doc.documentElement` or `<meta name="shader-avatar-sandbox" content="true">`.
  - Assert lazy evaluation: when `doc` initially has no sandbox marker at `createAvatarMediaBridge` construction (simulating `document_start`) and gains the marker before `getUserMedia()` / `enumerateDevices()` is called, the bridge bypasses interception.
  - Assert `createCameraCaptureController.refreshDevices()` excludes `shader-avatar-cam` entries.
  - Assert `createAudioCaptureController.refreshDevices()` excludes `shader-avatar-mic` entries.
- **Sad / boundary / regression paths**:
  - Assert non-sandbox documents, `doc: null`, and minimal mock `doc` objects without `querySelector` / `documentElement.getAttribute` continue to intercept normally without throwing.
  - Assert `index.html` contains `data-shader-avatar-app="true"`, `<meta name="shader-avatar-sandbox" content="true" />`, and filters `shader-avatar-cam` / `shader-avatar-mic` in its dropdown population helpers.
  - Assert `src/avatar-media-bridge.js` introduces zero new imports so `extension/page-bridge.js` stays free of disallowed modules.

#### Green — Implementation Changes
- Update `index.html` with `<html lang="en" data-shader-avatar-app="true">`, `<meta name="shader-avatar-sandbox" content="true" />`, and virtual-device filtering in `populateCameraDropdown()` / `populateDeviceDropdown()`.
- Add `isSandboxDocument(doc)` directly inside `src/avatar-media-bridge.js` and guard both `getUserMedia()` and `enumerateDevices()` with it.
- Filter out `shader-avatar-cam` in `src/camera-capture.js`'s `refreshDevices()` and `shader-avatar-mic` in `src/audio-capture.js`'s `refreshDevices()`.

---

### Phase 4: Deduplicate Candidate Promotion & Sync Reset Metadata (`SLR-4`)

**Target Source**: `src/custom-shader-panel.js`
**Target Tests**: `tests/custom-shader-panel.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert calling `compileAndPromoteCandidate()` twice with the same `requestId` (e.g., once from `subscribeCustomGenStateChanges` and once from the `generateBtn` response) compiles, saves, and activates only once.
  - Assert when a second generation starts (new `activeRequestId`), an older in-flight promotion or repair response for the previous `requestId` does **not** overwrite the newer shader record or trigger `onShaderActivated`.
  - Assert clicking `resetGlslBtn` ("Reset Starter") invokes `onShaderActivated` with cleared `prompt: ""` and `title: ""` metadata (while still clearing `record.glsl` and preserving `previousGlsl` for Revert).
- **Sad / edge paths**:
  - Assert an overlapping concurrent call to `compileAndPromoteCandidate()` with the same `requestId` while the first promotion's `saveRecord` promise is still pending is safely ignored (no duplicate `compileShader`, `saveRecord`, or `requestRepair`).
  - Assert a failed compile on a superseded `requestId` does not roll back the newly active shader or write an error over the newer generation state.

#### Green — Implementation Changes
- Add `activeRequestId` and `inFlightPromotionRequestId` guards alongside `promotedRequestId` in `createCustomShaderPanel()`.
- Short-circuit `compileAndPromoteCandidate()` when `requestId` matches `promotedRequestId`, matches `inFlightPromotionRequestId`, or is superseded by a newer `activeRequestId` (re-checking after async `requestRepair` and `saveRecord` awaits).
- Check `promotedRequestId` after `requestGenerate` resolves in the `generateBtn` handler.
- Update `resetGlslBtn` to invoke `onShaderActivated` with cleared `prompt: ""` / `title: ""` metadata and current `updatedAt`.

---

### Phase 5: Extension / PWA Build Sync, Static Checks & Contract Verification (`SLR-5`)

**Target Artifacts**: `extension/page-bridge.js`, `extension/lib/*`, `sw.js` (if changed)
**Target Tests**: `tests/extension-package.test.js`, `tests/src-jsdoc-contract.test.js`

#### Verification Steps
1. Run `./build-extension.sh extension` so `extension/page-bridge.js` and `extension/lib/*` match `src/*`.
2. Run `./build-pwa.sh` (without `--serve`) if needed to keep `sw.js` precache hash up to date.
3. Run static checks (no test execution):
   - `deno check` on all modified `src/` files.
   - `deno lint` on all modified `src/` and `tests/` files.
   - `deno fmt --check` on all modified `src/` and `tests/` files.
4. Report all modified test files and exact commands for Luke to run manually:

```bash
./test.sh --check tests/avatar-engine.test.js tests/custom-shader-validator.test.js tests/shader-prompt.test.js tests/avatar-media-bridge.test.js tests/camera-capture.test.js tests/audio-capture.test.js tests/custom-shader-panel.test.js tests/extension-package.test.js tests/src-jsdoc-contract.test.js
```

Full suite:

```bash
./test.sh --check
```
