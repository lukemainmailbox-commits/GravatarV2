# Extension On/Off Switch Live Toggle — TDD Implementation Plan

> Natural-language specification: [EXTENSION_ON_OFF_SWITCH_REVIEW.md](../../EXTENSION_ON_OFF_SWITCH_REVIEW.md)

## Goal

Implement the Hybrid Persistent Switchable Track architecture from [EXTENSION_ON_OFF_SWITCH_REVIEW.md](../../EXTENSION_ON_OFF_SWITCH_REVIEW.md) using strict Red -> Green -> Refactor Test-Driven Development so toggling **Avatar On / Avatar Off** switches active `"replace"`-mode WebRTC calls seamlessly between the GLSL avatar and raw physical camera/microphone without refreshing the page, while keeping `"virtual-device"` mode non-intercepting when disabled and dispatching `devicechange` events on toggle.

## Scope

### In Scope

- **Non-destructive audio bypass & lazy `AudioContext`** in `src/avatar-audio-pipeline.js`: `setBypass`, `isBypassed`, `bypassed` option, `mutedByExtension` ownership tracking, flat Web Audio bypass in `"studio"` mode, and lazy `AudioContext` + cloned analysis track initialization for native passthrough tracks.
- **Raw camera passthrough rendering** in `src/avatar-engine.js`: `enabled === false` passthrough branch rendering `programs.cameraPrep` directly to the default framebuffer with `u_cameraMirror = 0.0` and `u_cameraBlur = 0.0`, native webcam canvas auto-sizing and resolution restoration on re-enable, dark clear fallback when no camera pixels are ready, and skipping `audioReader()`/`uploadAudioTexture()` when disabled.
- **Hybrid persistent session lifecycle & `devicechange`** in `src/avatar-media-bridge.js`: keep `"replace"`-mode `VideoSession` and `AudioSession` instances alive across `OFF -> ON`, `ON -> OFF`, and `ON -> OFF -> ON`; keep `"virtual-device"` mode non-intercepting when `enabled === false`; unify `wantsCamera` checks in `syncSharedCamera()` via `needsPhysicalCamera()`; single-prompt combined `{ audio, video }` acquisition when starting `OFF`; actionable `NotAllowedError` `lastCameraError` when switching `ON -> OFF` without camera permission; `videoPassthroughActive` on `AvatarBridgeStatus`; and `mediaDevices.dispatchEvent(new Event("devicechange"))` when `enabled` changes.
- **Duplicate `SETTINGS_UPDATE` deduplication** in `extension/content-script.js`: drop duplicate `storage.onChanged` echoes sharing the same `_updatedAt` across `storage.local` and `storage.sync` while preserving `{ force: true }` hydration on `SETTINGS_REQUEST`.
- **Popup passthrough status & paused preview feedback** in `src/extension/popup-controller.js`, `extension/popup.html`, and `extension/popup.css`: display `"Avatar off — passing through real camera/mic"`, surface `lastCameraError`, keep the popup preview `AvatarEngine` rendering (`enabled: true` in `getPreviewEngineSettings()`), and show `.is-paused` + `"PAUSED"` badge overlay when `settings.enabled === false`.
- **Bundle & packaging sync** via `scripts/build-extension.js`, `scripts/package-cws.js`, and `scripts/build-safari.js --no-xcode`.
- **Deterministic Deno unit tests** (happy and sad paths) in `tests/avatar-audio-pipeline.test.js`, `tests/avatar-engine.test.js`, `tests/avatar-media-bridge.test.js`, `tests/content-script.test.js`, `tests/popup-controller.test.js`, and `tests/extension-package.test.js`.

### Out of Scope

- `RTCPeerConnection` / `RTCRtpSender.replaceTrack()` monkey-patching (rejected Option B in the spec).
- Eliminating the one-time tab reload required for tabs already open before extension install or reload (`manifest.json` `document_start` injection behavior).
- Eliminating the pre-existing `document_start` async hydration window before `SETTINGS_UPDATE` arrives (Cause 5.3; once `"replace"` sessions switch live, any startup hydration mismatch self-corrects on the next frame without refresh).
- Changes to standalone `index.html`, `src/llm/*`, or built-in Voice Orb / Singularity shader math.
- Modifying `EXTENSION_ON_OFF_SWITCH_REVIEW.md` or `TDD_PLAN.md`.

---

## Findings Traceability Matrix

| Spec Cause / Section | Summary | TDD Phase | Source File(s) | Target Test File(s) |
| --- | --- | --- | --- | --- |
| Cause 1 (`ON -> OFF` teardown) | Disposing `AvatarEngine` & `AvatarAudioPipeline` freezes video and kills mic track | Phases 1, 2, 3 | `src/avatar-audio-pipeline.js`, `src/avatar-engine.js`, `src/avatar-media-bridge.js` | `tests/avatar-audio-pipeline.test.js`, `tests/avatar-engine.test.js`, `tests/avatar-media-bridge.test.js` |
| Cause 2 (`OFF -> ON` bypass) | `getUserMedia()` returns raw stream with zero bridge handles in `"replace"` mode | Phases 1, 2, 3 | `src/avatar-audio-pipeline.js`, `src/avatar-engine.js`, `src/avatar-media-bridge.js` | `tests/avatar-audio-pipeline.test.js`, `tests/avatar-engine.test.js`, `tests/avatar-media-bridge.test.js` |
| Cause 3 (`ON -> OFF -> ON` latch) | Emptied `videoSessions` / `audioSessions` prevent re-enabling without reload | Phases 1, 2, 3 | `src/avatar-audio-pipeline.js`, `src/avatar-engine.js`, `src/avatar-media-bridge.js` | `tests/avatar-audio-pipeline.test.js`, `tests/avatar-engine.test.js`, `tests/avatar-media-bridge.test.js` |
| Cause 4 (Missing `devicechange`) | `enumerateDevices()` hides/shows virtual IDs on toggle without firing `devicechange` | Phase 3 | `src/avatar-media-bridge.js` | `tests/avatar-media-bridge.test.js` |
| Cause 5.1 (Duplicate `SETTINGS_UPDATE`) | Identical `_updatedAt` in `storage.local` + `storage.sync` sends two updates per click | Phase 4 | `extension/content-script.js` | `tests/content-script.test.js` |
| Cause 5.2 (Popup status & preview) | `#popup-status` & preview do not show passthrough / paused state cleanly | Phase 5 | `src/extension/popup-controller.js`, `extension/popup.html`, `extension/popup.css` | `tests/popup-controller.test.js`, `tests/extension-package.test.js` |
| Spec §6 (Bundle sync) | Sync `extension/page-bridge.js`, `extension/lib/*`, `dist/cws/*`, `dist/safari/*` | Phase 6 | `scripts/build-extension.js`, `scripts/package-cws.js`, `scripts/build-safari.js` | `tests/extension-package.test.js`, `tests/cws-package.test.js`, `tests/safari-extension.test.js` |

---

## TDD Workflow & Harness Rules

1. **Red**: Write or update failing `Deno.test` cases (covering both happy paths and sad/edge paths) in the phase's target test file(s).
2. **Green**: Implement the smallest production change in `src/` or `extension/` needed to satisfy the tested behavior.
3. **Refactor**: Extract small helpers where duplication or drift would occur (such as `needsPhysicalCamera()`), keep comments minimal/intent-focused, and remove any existing top-of-file header comment in modified files (notably the `@fileoverview` block at lines 1–13 of `src/avatar-audio-pipeline.js`).
4. **Manual Verification Gate**: Per Luke's Coding Harness, the assistant writes/updates test files and production code without running `deno test` directly; Luke runs the listed `deno test --allow-read` and `deno check` commands manually.

---

## Ordered Phased TDD Implementation Steps

### Phase 1: Non-Destructive Audio Bypass, `mutedByExtension` & Lazy `AudioContext`
**Target Source**: `src/avatar-audio-pipeline.js`
**Target Tests**: `tests/avatar-audio-pipeline.test.js`

#### Red — Tests to Write First
- **Happy path — `setBypass(true)` / `setBypass(false)`**:
  - `setBypass(true)` returns `null` from `readSamples()`, keeps `inputTrack.stopped === false` and `pipeline.isDisposed() === false`, reports `pipeline.isBypassed() === true` and `pipeline.isMuted() === false`.
  - `setBypass(false)` restores `readSamples()` output and active `mode`.
- **Happy path — `"studio"` mode flat bypass**:
  - `setBypass(true)` flattens `highpass.frequency` (`10`), `compressor` (`threshold: 0`, `knee: 0`, `ratio: 1`), and sets `outGain.gain` to `1.0` even when `mode === "mute"`.
  - `setBypass(false)` restores `"studio"` (`85` Hz, `-18 / 12 / 3`, `1.05` gain) or `"mute"` (`0.0` gain).
- **Happy path — Lazy `AudioContext` in native `"passthrough"`**:
  - Constructing `createAvatarAudioPipeline(inStream, { mode: "passthrough", bypassed: true })` returns the native `inputTrack`, instantiates zero `AudioContext` instances (`getContextState() === "none"`), and lazily creates `AudioContext` + cloned analysis track only when `setBypass(false)` is called.
  - Calling `dispose()` while still bypassed (`audioCtx === null`) succeeds cleanly without throwing.
- **Sad / edge paths — `mutedByExtension` & lifecycle**:
  1. External call-app mute (`inputTrack.enabled = false` while `mode === "passthrough"`) is preserved across `setBypass(true)` and `setBypass(false)` (never unexpectedly unmuting the call).
  2. Extension mute (`mode === "mute"` sets `inputTrack.enabled = false` and `mutedByExtension = true`): `setBypass(true)` restores `inputTrack.enabled = true`, and `setBypass(false)` re-applies `mode === "mute"` (`inputTrack.enabled = false`).
  3. Calling `setMode("mute")` while `bypassed === true` updates stored `mode` to `"mute"` without muting `inputTrack` until `setBypass(false)`.
  4. Calling `setBypass(...)` after `dispose()` is a safe no-op.

#### Green — Implementation Changes (`src/avatar-audio-pipeline.js`)
- Remove the top-of-file `@fileoverview` header comment (lines 1–13).
- Add `bypassed` option (default `false`) to `AvatarAudioPipelineOptions` and `setBypass` / `isBypassed` to `AvatarAudioPipeline`.
- Track `bypassed` and `mutedByExtension` internal flags.
- Extract `ensureAudioGraph()` so `usesNativeOutTrack && bypassed` defers creating `AudioContext`, `clonedAnalysisTrack`, `source`, `analyser`, and `silentSink` until `setBypass(false)`; keep `"studio"` mode creating its Web Audio graph immediately in flat bypass when `bypassed: true` so outgoing track identity never changes across `OFF -> ON`.
- Update `applyMode()`, `readSamples()`, `isMuted()`, `getContextState()`, and `null`-safe `dispose()`.

---

### Phase 2: Camera Passthrough Mode in `AvatarEngine`
**Target Source**: `src/avatar-engine.js`
**Target Tests**: `tests/avatar-engine.test.js`

#### Red — Tests to Write First
- Update `createFakeWebGL2Canvas()` with `COLOR_BUFFER_BIT: 0x4000`, `clearColor(r, g, b, a)`, `clear(mask)`, and clear/draw tracking.
- **Happy path — `enabled: false` with ready `cameraVideo`**:
  - `renderFrame()` draws directly to default framebuffer (`null`) using `programs.cameraPrep` with `u_cameraMirror = 0.0` and `u_cameraBlur = 0.0` (even when `settings.camera.mirror === true` and `settings.camera.blur === true`).
  - Skips `programs.voice`, `programs.singularity`, `programs.custom`, and `programs.composite`; does not call `audioReader()`.
  - Calls `track.requestFrame()` on captured tracks.
  - Resizes canvas to `cameraVideo.videoWidth x cameraVideo.videoHeight` when `autoSizeCanvas === true`.
- **Happy path — `enabled: false -> true` recovery**:
  - `setSettings({ enabled: true })` restores canvas size via `resolveAvatarDimensions(settings.resolution)` when `autoSizeCanvas === true`, and the next `renderFrame()` renders the active avatar shader again.
- **Sad / edge paths — `enabled: false` without ready camera**:
  - Skips shader programs and clears default framebuffer via `gl.clearColor(0.04, 0.05, 0.07, 1.0)` and `gl.clear(gl.COLOR_BUFFER_BIT)`.
  - Clears `cameraTex` when `cameraVideo` is cleared after previously uploading live pixels.
  - Survives `uploadCameraTexture` throwing without breaking `tickRaf` or skipping `requestFrame()`.

#### Green — Implementation Changes (`src/avatar-engine.js`)
- In `setSettings(next)`: track `prevEnabled = settings.enabled`; when `autoSizeCanvas && ((!prevEnabled && settings.enabled) || settings.resolution !== prevRes)`, resize canvas to `resolveAvatarDimensions(settings.resolution)`.
- In `renderFrame(now)`: add an early `!settings.enabled` branch:
  - Call `analyzer.reset()` without invoking `audioReader()` or `uploadAudioTexture()`.
  - Attempt `uploadCameraTexture(gl, cameraTex, cameraVideo, false)` when `cameraVideo` is present (inside `try/catch`); clear `cameraTex` if `!cameraVideo && cameraTexHasLivePixels`.
  - If live camera pixels exist (`camUploaded || (cameraVideo && cameraTexHasLivePixels)`): resize via `setSize(cameraVideo.videoWidth, cameraVideo.videoHeight)` when `autoSizeCanvas` is enabled and video dimensions are positive; bind `vao`, `null` framebuffer, viewport, `programs.cameraPrep`, `TEXTURE1`=`cameraTex`, `u_cameraMirror = 0.0`, `u_cameraBlur = 0.0`, `u_resolution`, `u_cameraResolution`, `u_cameraTex = 1`, and draw.
  - Otherwise bind `null` framebuffer, viewport, and clear to `(0.04, 0.05, 0.07, 1.0)` (guarded on `gl.clearColor` / `gl.clear` availability).
  - Run captured-track `requestFrame()` loop and FPS window update before returning.

---

### Phase 3: Hybrid Persistent Sessions, Shared Camera Lifecycle & `devicechange`
**Target Source**: `src/avatar-media-bridge.js`
**Target Tests**: `tests/avatar-media-bridge.test.js`

#### Red — Tests to Write First
- **Conscious contract update** (`tests/avatar-media-bridge.test.js:537-599`):
  - Update `"updateSettings tears down active sessions when enabled becomes false"` to `"updateSettings preserves active sessions in passthrough mode when enabled becomes false and recovers on re-enable"`: assert `activeVideoSessions === 1`, `activeAudioPipelines === 1`, `engineDisposed === false`, `pipelineDisposed === false`, `hwMic.stopped === false`, `videoPassthroughActive === true`, `audioReactiveRunning === false`, pipeline `setBypass(true)` called, and physical camera acquired for passthrough; then `updateSettings({ enabled: true })` calls `setBypass(false)`, restores `audioReader`, and stops the physical camera when `camera.enabled === false`.
- **Happy path — `shouldInterceptVideo` / `shouldInterceptAudio`**:
  - `"replace"` mode with `enabled: false` returns `true` for default `{ video: true }` and `{ audio: true }` so switchable passthrough sessions are created.
  - Explicit `VIRTUAL_CAMERA_ID` / `VIRTUAL_MIC_ID` requests with `enabled: false` return `false`.
  - `"virtual-device"` mode with `enabled: false` returns `false` for both default and virtual device constraints.
- **Happy path — `OFF -> ON` mid-call in `"replace"` mode**:
  - Starting with `initialSettings: { enabled: false, camera: { enabled: false } }` and calling `getUserMedia({ audio: true, video: true })` acquires physical mic + cam in one `rawGetUserMedia` prompt, passes `bypassed: true` to `pipelineFactory`, and starts `VideoSession` in passthrough (`videoPassthroughActive === true`, `cameraLayerRunning === true`, `engine.audioReader === null`).
  - Calling `updateSettings({ enabled: true })` flips `engine` to `enabled: true`, calls `setBypass(false)`, wires `audioReader`, and tears down the physical camera (`camera.enabled === false`).
- **Happy path — `devicechange` event**:
  - Toggling `enabled` (`true -> false` and `false -> true`) dispatches a `"devicechange"` event on `mediaDevices` in both `"replace"` and `"virtual-device"` modes; non-`enabled` patches (such as `shader` or `fps`) do not dispatch `"devicechange"`.
- **Sad / edge paths**:
  1. Rapid `ON -> OFF -> ON` while `acquirePhysicalCameraStream()` is still pending stops the late hardware camera track and leaves `cameraLayerRunning === false`.
  2. Switching `ON -> OFF` when `rawGetUserMedia({ video })` rejects with `NotAllowedError` keeps `videoSessions` alive (so toggling back `ON` works immediately) and sets an actionable `lastCameraError` mentioning camera access/permission.
  3. Missing `mediaDevices.dispatchEvent` does not throw on `enabled` toggle.

#### Green — Implementation Changes (`src/avatar-media-bridge.js`)
- Update `shouldInterceptVideo()` and `shouldInterceptAudio()` for hybrid `"replace"` vs `"virtual-device"` behavior.
- Add `videoPassthroughActive` to `AvatarBridgeStatus` and `getStatus()`.
- Extract `needsPhysicalCamera()` (`Boolean(videoSessions.size > 0 && (!settings.enabled || settings.camera.enabled))`) and replace all 4 `wantsCamera` checks in `syncSharedCamera()`.
- When `!settings.enabled` and camera acquisition fails with `NotAllowedError`/`PermissionDeniedError`, set `lastCameraError` to `"Allow camera access on this tab to switch to real webcam (permission required)"`.
- Update `getUserMedia()` combined `{ audio, video }` condition to check `(!settings.enabled || settings.camera.enabled)` so starting `OFF` acquires both in one prompt and passes `preCamStream` into `createVideoSession()`.
- Pass `bypassed: !settings.enabled` into `pipelineFactory(...)` in `createAudioSession()`.
- Update `syncAudioReaderAcrossVideos()` so `reader` is bound only when `settings.enabled && primaryAudioPipeline && !primaryAudioPipeline.isDisposed()`.
- Replace the destructive `if (!settings.enabled)` block in `updateSettings(patch)`:
  - Record `const prevEnabled = settings.enabled;` before `mergeAvatarSettings`.
  - Update each `audioSessions` entry via `entry.pipeline.setMode(settings.audio.mode)` and `entry.pipeline.setBypass?.(!settings.enabled)`.
  - Only auto-create a lazy audio session when `settings.enabled && settings.audio.reactive && settings.interceptMode === "replace" && videoSessions.size > 0 && audioSessions.size === 0`.
  - Call `syncAudioReaderAcrossVideos()`, forward `settings` to every `session.engine.setSettings(settings)`, and call `await syncSharedCamera(firstSession?.originalVideoConstraint ?? true)` when `videoSessions.size > 0`.
  - Emit status, and when `prevEnabled !== settings.enabled`, safely dispatch `new Event("devicechange")` on `mediaDevices`.

---

### Phase 4: Deduplicate `SETTINGS_UPDATE` Echoes in Content Script
**Target Source**: `extension/content-script.js`
**Target Tests**: `tests/content-script.test.js`

#### Red — Tests to Write First
- **Happy path — Identical `_updatedAt` echo deduplication**:
  - Triggering two `storage.onChanged` events with identical `_updatedAt` (mirroring `storage.local` + `storage.sync` writes) sends only **1** `SETTINGS_UPDATE` message to `MAIN` world.
  - A newer `_updatedAt` propagates normally; an older `_updatedAt` is ignored.
- **Sad / edge path — Late `SETTINGS_REQUEST` hydration**:
  - After initial `pushStoredSettings()` sets `latestObservedStamp = T`, a subsequent `SETTINGS_REQUEST` from a late-booting `page-bridge.js` still forces delivery of the stored settings with `_updatedAt === T`.
  - Payloads missing `_updatedAt` (`stamp === 0`) still relay safely.

#### Green — Implementation Changes (`extension/content-script.js`)
- Update `postSettingsToPage(settings, { force = false } = {})` to return early when `stamp > 0 && (stamp < latestObservedStamp || (!force && stamp === latestObservedStamp))`.
- Update `pushStoredSettings({ force = false } = {})` to pass `{ force }` to `postSettingsToPage`.
- Pass `{ force: true }` from the `SETTINGS_REQUEST` message handler.

---

### Phase 5: Popup Passthrough Status & Paused Preview Feedback
**Target Source**: `src/extension/popup-controller.js`, `extension/popup.html`, `extension/popup.css`
**Target Tests**: `tests/popup-controller.test.js`, `tests/extension-package.test.js`

#### Red — Tests to Write First
- `tests/popup-controller.test.js`:
  - Add `"preview-frame"` and `"preview-paused-badge"` to `createPopupEnv()`.
  - **Happy path — Passthrough status**: When `queryActiveTabStatus` returns `{ enabled: false, activeVideoSessions: 1, activeAudioPipelines: 1, videoPassthroughActive: true }`, `#popup-status` renders `"Avatar off — passing through real camera/mic"`.
  - **Happy path — Paused preview indicator**: Toggling `#enabled-btn` to `Avatar Off` adds `.is-paused` to `#preview-frame`, unhides `#preview-paused-badge`, updates `#enabled-btn` text/`aria-pressed`, and keeps the popup preview `AvatarEngine` configured with `enabled: true` so preview rendering does not go blank.
  - **Sad / edge path — Permission error priority**: When `queryActiveTabStatus` returns `{ enabled: false, activeVideoSessions: 1, lastCameraError: "Allow camera access on this tab to switch to real webcam (permission required)" }`, `#popup-status` surfaces the camera notice rather than masking it.
- `tests/extension-package.test.js`:
  - Assert `extension/popup.html` contains `id="preview-frame"` and `id="preview-paused-badge"` and `extension/popup.css` defines `.preview-frame.is-paused` while continuing to pass all WCAG 2.2 AA structure checks.

#### Green — Implementation Changes (`src/extension/popup-controller.js`, `extension/popup.html`, `extension/popup.css`)
- In `extension/popup.html`: add `id="preview-frame"` on `.preview-frame` and `<span id="preview-paused-badge" class="preview-paused-badge" aria-hidden="true" hidden>PAUSED</span>`.
- In `extension/popup.css`: style `.preview-frame.is-paused` (dimmed canvas) and `.preview-paused-badge` pill (including `@media (forced-colors: active)` visibility).
- In `src/extension/popup-controller.js`:
  - Bind `previewFrame` and `previewPausedBadge` in `el`.
  - Keep `enabled: true` in `getPreviewEngineSettings()` for the popup's local preview `AvatarEngine`.
  - Toggle `.is-paused` on `el.previewFrame` and `el.previewPausedBadge.hidden = settings.enabled` in `syncUI()`.
  - Update `refreshTabStatus()` to show `"Avatar off — passing through real camera/mic"` when `(s.activeVideoSessions > 0 || s.activeAudioPipelines > 0) && (!s.enabled || s.videoPassthroughActive)`.

---

### Phase 6: Rebuild Extension & Safari Bundles
- Run:
  - `deno run --allow-read --allow-write scripts/build-extension.js`
  - `deno run --allow-read --allow-write scripts/package-cws.js`
  - `deno run --allow-read --allow-write scripts/build-safari.js --no-xcode`
- Confirm `extension/page-bridge.js` does not bundle `src/llm/*` or `src/audio-capture.js`, and `extension/lib/*` matches `src/*`.

---

## Files / Areas Likely to Be Touched

- **Modified source files**:
  - `src/avatar-audio-pipeline.js` (remove top `@fileoverview` comment on edit)
  - `src/avatar-engine.js`
  - `src/avatar-media-bridge.js`
  - `extension/content-script.js`
  - `src/extension/popup-controller.js`
  - `extension/popup.html`
  - `extension/popup.css`
- **Rebuilt / synced artifacts**:
  - `extension/page-bridge.js`
  - `extension/lib/audio-analysis.js` / `extension/lib/avatar-audio-pipeline.js` / `extension/lib/avatar-engine.js` / `extension/lib/extension/popup-controller.js` (via `scripts/build-extension.js`)
  - `dist/cws/*` and `dist/safari/*`
- **Modified test files**:
  - `tests/avatar-audio-pipeline.test.js`
  - `tests/avatar-engine.test.js`
  - `tests/avatar-media-bridge.test.js`
  - `tests/content-script.test.js`
  - `tests/popup-controller.test.js`
  - `tests/extension-package.test.js`
- **Untouched reference specs**:
  - `EXTENSION_ON_OFF_SWITCH_REVIEW.md`
  - `TDD_PLAN.md`

---

## Edge Cases, Risks & Pitfalls

1. **Camera permission denied on `ON -> OFF` mid-call**: Keep `videoSessions` alive so toggling back `ON` still works, and surface `lastCameraError` (`"Allow camera access on this tab to switch to real webcam (permission required)"`) in `#popup-status`.
2. **Passthrough orientation & blur**: Force `u_cameraMirror = 0.0` and `u_cameraBlur = 0.0` in `AvatarEngine` whenever `!settings.enabled` so remote peers see an unmirrored, unblurred webcam feed.
3. **Resolution switching**: Auto-size the canvas to the acquired webcam's `videoWidth x videoHeight` during passthrough (when `autoSizeCanvas` is `true`) and restore `resolveAvatarDimensions(settings.resolution)` when `settings.enabled` returns to `true`.
4. **`mutedByExtension` vs. call-app mute**: Only restore `inputTrack.enabled = true` on `setBypass(true)` if the extension itself muted the track for `mode === "mute"`.
5. **Rapid `ON -> OFF -> ON` race**: Unify all 4 `wantsCamera` checks inside `syncSharedCamera()` behind `needsPhysicalCamera()` so `sharedCamPending` / `sharedCamDirty` re-evaluates consistently across `acquirePhysicalCameraStream()` and `videoEl.play()`.
6. **Popup preview black-screen trap**: `getPreviewEngineSettings()` must keep `enabled: true` for the popup's local preview `AvatarEngine` while `.is-paused` + `"PAUSED"` badge visually signal the off state.
7. **Fake WebGL2 test harness update**: `createFakeWebGL2Canvas()` in `tests/avatar-engine.test.js` needs `COLOR_BUFFER_BIT`, `clearColor`, and `clear` before Phase 2 tests can verify dark-frame fallback.
8. **Conscious test update**: `tests/avatar-media-bridge.test.js:537` currently asserts the old destructive `ON -> OFF` teardown and must be updated in Phase 3 Red to assert passthrough preservation.

---

## Verification

### Automated Unit Tests & Type Check (for Luke to run manually)

- Per-phase focused runs:
  - `deno test --allow-read tests/avatar-audio-pipeline.test.js`
  - `deno test --allow-read tests/avatar-engine.test.js`
  - `deno test --allow-read tests/avatar-media-bridge.test.js`
  - `deno test --allow-read tests/content-script.test.js`
  - `deno test --allow-read tests/popup-controller.test.js tests/extension-package.test.js`
- Full test suite & type check:
  - `deno test --allow-read`
  - `deno check src/**/*.js scripts/*.js`

### Manual Browser Verification Checklist

1. Rebuild bundles (`scripts/build-extension.js` / `scripts/build-safari.js --no-xcode`) and reload the unpacked extension.
2. **`ON -> OFF` mid-call**: Join with `Avatar On` and `Enable Camera` unchecked -> click `Avatar Off` -> confirm video switches immediately to live unmirrored/unblurred webcam without refreshing, camera LED turns on, and mic audio remains audible.
3. **`ON -> OFF -> ON` mid-call**: Click `Avatar On` -> confirm video returns immediately to the active GLSL shader and physical camera LED turns off (`camera.enabled === false`).
4. **`OFF -> ON` mid-call**: Turn `Avatar Off`, reload call tab, join call with real webcam/mic -> click `Avatar On` -> confirm call switches live to the shader avatar without refreshing.
5. **`Mute (Standby)` + `Avatar Off`**: Confirm toggling `Avatar Off` restores mic audio if muted by extension, while preserving a mute toggled inside the call app's own UI.
6. **`Virtual Device Only`**: Toggle `Avatar On/Off` and confirm the call app's device list updates via `devicechange`.
