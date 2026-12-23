# Fix Pause Button to Freeze Live Feed ("Dropped Connection" Mode) Plan

## Goal

Make the browser extension's Pause button genuinely freeze the live outgoing video call feed—not just the popup shader preview—so users get a reliable "connection dropped" freeze-frame effect across shader avatars, camera-layered avatars, and raw webcam passthrough, while keeping complexity low and preserving WCAG 2.2 AA pause accessibility.

## Root Cause Analysis

`settings.paused` **already propagates** end-to-end from `src/extension/popup-controller.js` / `extension/options.js` -> `src/extension/webext-api.js` (`storage.local` + `storage.sync`) -> `extension/content-script.js` (`SETTINGS_UPDATE`) -> `extension/page-bridge.js` (`src/extension/page-bridge-entry.js`) -> `src/avatar-media-bridge.js` (`updateSettings`) -> live call `AvatarEngine.setSettings(settings)`.

The mismatch between the popup preview and the live call feed happens inside **`src/avatar-engine.js`** (plus missing status/UI feedback in **`src/avatar-media-bridge.js`** and **`src/extension/popup-controller.js`**):

1. **Live audio reactivity ignores `paused` (`src/avatar-engine.js:630–677`)**:
   - `settings.paused` only sets `motionScale = 0`, which freezes `simTime` (`u_time`) and camera orbit drift (`dt = 0`).
   - `renderFrame()` still polls `audioReader()`, passes `rawDt` into `analyzer.update(...)`, repacks `audioTexBuf`, uploads `u_audioTex` via `uploadAudioTexture()`, and sends live `u_audio` and `u_beatPulse` every frame.
   - Because the popup preview has `Test Mic` off by default (`audioReader === null`) while a live call tab has an active microphone (`primaryAudioPipeline.readSamples`), the popup appears completely frozen while the live call feed keeps pulsing, deforming, and glowing to voice and room sound (most visibly in `VOICE_ORB_FRAGMENT_SHADER`, `SINGULARITY_FRAGMENT_SHADER`, and `HORIZON_FRAGMENT_SHADER`).
2. **Live camera texture uploads ignore `paused` (`src/avatar-engine.js:682–695`)**:
   - Even when `settings.paused === true`, `renderFrame()` still calls `uploadCameraTexture(gl, cameraTex, cameraVideo, settings.camera.blur)` every frame whenever the camera layer is enabled.
   - Because `Test Camera` is off by default in the popup, the popup looks frozen while the live camera layer keeps moving in real time on the call.
3. **`Avatar Off` real-webcam passthrough bypasses `paused` (`src/avatar-engine.js:559–626`)**:
   - When `settings.enabled === false`, `renderFrame()` returns early before checking `settings.paused`, continuing to upload live webcam frames via `uploadCameraTexture(...)` on every tick.
4. **Orbit smoothing and missing live-feed status feedback (`src/avatar-engine.js:633`, `src/avatar-media-bridge.js:495–509`, `src/extension/popup-controller.js:756–763,900–944`)**:
   - Camera smoothing (`smooth = 1.0 - Math.exp(-10.0 * rawDt)`) continues running while paused.
   - `AvatarBridgeStatus` (`getStatus()`) omits `paused` (and still reports `audioReactiveRunning: true` when paused), so `#popup-status` keeps displaying `"Live in call (Voice Orb) · 1 video · 1 audio"` with no confirmation that the live call feed is frozen.
   - When idle and disabled (`!s.enabled`), `#popup-status` says `"Avatar paused on active tab"` and `#preview-paused-badge` displays `"PAUSED"` for both `!enabled` and `paused`, conflating **Avatar Off** with **Paused / Frozen**.

## Complexity & Trade-off Assessment: Keep & Fix vs. Remove

**Recommendation: Keep & fix as a true Live-Feed Freeze ("Dropped Connection" mode) — DO NOT remove.**

### Why Complexity Is Low (~60–90 lines of focused production changes)

- The storage, cross-world messaging, and bridge propagation pipeline for `settings.paused` is already built and tested.
- Both the popup preview and every live call `VideoSession` share `createAvatarEngine()` (`src/avatar-engine.js`).
- **WebGL2 / WebRTC constraint (why naive "stop rendering" is wrong and how to solve it simply)**:
  - WebGL2 defaults to `preserveDrawingBuffer: false`, and Chromium uses `canvas.captureStream(0)` + `track.requestFrame()` (while Firefox/Safari use `canvas.captureStream(fps)`).
  - Simply halting `renderFrame()` risks black frames or `"Camera failed / disconnected"` alerts in Google Meet, Zoom, Teams, or Discord.
  - Instead, **freezing all dynamic inputs and GPU texture uploads** (`simTime`, orbit `smooth`, cached `frozenFrameAudio` + `audioTex`, cached `cameraTex`) while continuing deterministic redraws and `finishFrame()` keeps WebRTC healthy with pixel-identical frozen frames (near-zero encoder bitrate) and zero extra FBOs or VRAM.
- Fixing the `!settings.enabled` branch too means users can also freeze their **raw webcam** mid-frame when Avatar is Off—the classic "Wi-Fi dropped mid-sentence" effect.

### Why Removing Pause Is Worse

- Removal touches ~8+ files (`src/avatar-settings.js`, `src/avatar-engine.js`, `extension/popup.html`, `src/extension/popup-controller.js`, `extension/options.html`, `extension/options.js`, `index.html`, `docs.html`, plus multiple test suites).
- It breaks exported JSON profile compatibility and PWA display-site parity.
- It weakens WCAG 2.2 AA SC 2.2.2 (Pause, Stop, Hide) motion accessibility while discarding a fun, differentiated feature that is cheaper to fix than to rip out.

## Scope

### In Scope

- **`src/camera-gpu.js`**:
  - Add a small helper `ensureCameraTextureMipmaps(gl, tex)` so toggling **Privacy Blur** ON while paused immediately generates mipmaps on the already-frozen `cameraTex` without uploading a new live webcam frame.
- **`src/avatar-engine.js`**:
  - Track `frozenFrameAudio` (cached last frame audio uniform snapshot), `cameraTexHasMipmaps`, and `lastCameraVideoWidth` / `lastCameraVideoHeight`.
  - When `settings.paused === true` and `settings.enabled === true`:
    - Keep `dt = 0` (`simTime` frozen) and set `smooth = 0` (freeze orbit/steer motion).
    - Skip `audioReader()`, `analyzer.update()`, `packAudioTextureData()`, and `uploadAudioTexture()`, reusing `frozenFrameAudio` (unless `!shaderAudioEnabled`, in which case zero `frozenFrameAudio` and upload silence so disabling Sound takes effect immediately).
    - Skip `uploadCameraTexture()` when `camEnabled` is true, keeping `cameraTex` frozen on the GPU and passing `hasFrame: camUploaded || (settings.paused && cameraTexHasLivePixels)` along with cached video dimensions into `computeFrameCameraUniforms(...)`.
    - Enforce privacy invariants while paused:
      - If `!camEnabled` (camera turned off or detached), still call `clearCameraTexture()` and reset `cameraTexHasLivePixels = false` / `cameraTexHasMipmaps = false`.
      - If `settings.camera.blur` is enabled while `cameraTexHasLivePixels && !cameraTexHasMipmaps`, call `ensureCameraTextureMipmaps(gl, cameraTex)`.
  - When `settings.paused === true` and `settings.enabled === false` (real webcam passthrough):
    - Skip `uploadCameraTexture()` while `cameraVideo` is present so `hasLiveCamera` re-draws the frozen `cameraTex` frame via `programs.cameraPrep` (using cached video dimensions).
    - If `cameraVideo` is detached (`null`), still clear `cameraTex` and render the dark standby color.
    - If paused before any camera frame has ever arrived (`cameraTexHasLivePixels === false`), do not capture a new live frame (privacy-safe dark standby).
  - Keep `renderFrame()` redrawing deterministically and calling `finishFrame(safeNow)` so WebRTC streams never go black or drop under `preserveDrawingBuffer: false`.
- **`src/avatar-media-bridge.js`**:
  - Add `paused: settings.paused` to `AvatarBridgeStatus` (`getStatus()`).
  - Gate `audioReactiveRunning` with `!settings.paused`.
  - Keep `needsPhysicalCamera()` unchanged so the physical camera stays warm while paused for instant, glitch-free unfreezing (no re-prompt or spin-up delay).
- **`src/extension/popup-controller.js`, `extension/popup.html`, `extension/options.html`**:
  - Update `#popup-status` in `refreshTabStatus()` to distinguish live vs. frozen live feed (e.g., `"Feed frozen in call (...)"` / `"Live feed frozen (real camera)"`) and fix idle-off wording (`"Avatar off on active tab"` instead of `"Avatar paused on active tab"`).
  - Clarify `#preview-paused-badge` text (`"FROZEN"` when `settings.paused`, `"OFF"` when `!settings.enabled && !settings.paused`).
  - Hide/stop `#beat-dot` while `settings.paused` is true.
  - Clarify `#pause-btn` tooltip (`"Freeze or resume live feed (P)"`) and `#options-paused` label (`"Freeze Live Feed"` / `"Pause Live Feed"`).
- **Bundle Sync**:
  - Rebuild `extension/page-bridge.js`, `extension/lib/`, and `dist/{cws,firefox,safari}` via `./build-extension.sh --no-xcode` (or `./build-extension.sh`).
- **Automated Deno Tests**:
  - Update/add happy-path and sad/edge-path coverage in `tests/camera-gpu.test.js`, `tests/avatar-engine.test.js`, `tests/avatar-media-bridge.test.js`, `tests/popup-controller.test.js`, and `tests/extension-package.test.js`.

### Out of Scope

- Removing `settings.paused` or changing the portable JSON profile schema (`src/avatar-settings.js` already supports `paused: boolean`).
- Fake network-lag visual effects (e.g., pixelation or buffering spinner overlays) — candidate future enhancement.
- Rewriting the standalone PWA (`index.html`), which automatically inherits the improved engine freeze behavior from `src/avatar-engine.js` without needing DOM changes.
- Automatically muting outgoing microphone audio on pause unless Luke opts in (see Open Decisions below).

## Open Decisions to Confirm Before Implementation

1. **Outgoing Mic Audio While Frozen**:
   - **Option A (Recommended default in this plan)**: *Freeze video only* — safest UX; users mute their mic via their call app or the existing `Mic Mode: Mute (Standby)`.
   - **Option B (Full "Dropped Connection" illusion)**: *Freeze video + non-destructive mic silence* — add `setPaused(paused)` to `src/avatar-audio-pipeline.js` reusing the existing `mutedByExtension` guard (so unfreezing never overrides a call-app mute), and surface a clear note in `#popup-status` if no mic pipeline is intercepted (~25–35 extra lines).
2. **Button Label**:
   - **Option A**: Keep **`Pause` / `Resume`** (matches PWA & shortcut `P`, with updated tooltip `"Freeze or resume live feed (P)"`).
   - **Option B**: Rename the extension header button to **`Freeze` / `Unfreeze`** (leans directly into the cheeky "connection dropped" feature; shortcut `P` still works).

## Ordered Implementation Steps

1. **Add frozen texture mipmap helper (`src/camera-gpu.js`)**:
   - Export `ensureCameraTextureMipmaps(gl, tex)` that binds `TEXTURE1`, sets `TEXTURE_MIN_FILTER` to `LINEAR_MIPMAP_LINEAR`, and calls `gl.generateMipmap(gl.TEXTURE_2D)` without calling `texImage2D`.
2. **Implement true live-feed freeze in `src/avatar-engine.js`**:
   - Cache `frozenFrameAudio`, `cameraTexHasMipmaps`, `lastCameraVideoWidth`, and `lastCameraVideoHeight`.
   - Freeze `dt`, `smooth`, audio polling/analysis/texture uploads, and camera texture uploads in both `enabled: true` and `enabled: false` branches when `settings.paused === true`.
   - Preserve privacy clear (`clearCameraTexture()`), on-demand blur mipmaps (`ensureCameraTextureMipmaps()`), and zeroed audio uniforms when `!shaderAudioEnabled` while paused.
   - Keep `renderFrame()` drawing deterministically and calling `finishFrame(safeNow)` to keep WebRTC streams alive.
3. **Expose `paused` status in `src/avatar-media-bridge.js`**:
   - Add `paused: settings.paused` to `AvatarBridgeStatus` in `getStatus()` and gate `audioReactiveRunning` with `!settings.paused`.
   - Leave `needsPhysicalCamera()` unchanged so resuming is instantaneous without re-acquiring the webcam.
4. **Update popup and options UI feedback (`src/extension/popup-controller.js`, `extension/popup.html`, `extension/options.html`)**:
   - Update `refreshTabStatus()`, `syncUI()`, and `updateBeatDot()` in `src/extension/popup-controller.js` to show frozen live call states, distinguish `"FROZEN"` vs `"OFF"` in `#preview-paused-badge`, fix `"Avatar off on active tab"`, and hide `#beat-dot` while paused.
   - Clarify `#pause-btn` tooltip in `extension/popup.html` and `#options-paused` label in `extension/options.html`.
5. **Sync extension bundles**:
   - Run `./build-extension.sh --no-xcode` (or `./build-extension.sh`) so `extension/page-bridge.js`, `extension/lib/`, and packaged extension bundles reflect `src/` and `extension/`.
6. **Write/update automated Deno tests** (do **not** run them automatically — Luke runs tests manually):
   - Update/add tests across `tests/camera-gpu.test.js`, `tests/avatar-engine.test.js`, `tests/avatar-media-bridge.test.js`, `tests/popup-controller.test.js`, and `tests/extension-package.test.js`.

## Files & Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `src/camera-gpu.js` | Edit | Add `ensureCameraTextureMipmaps(gl, tex)` for on-demand blur while paused |
| `src/avatar-engine.js` | Edit | Freeze `simTime`, orbit `smooth`, audio polling/uploads, and camera uploads (shader & passthrough modes) while preserving privacy invariants and WebRTC frame pumping |
| `src/avatar-media-bridge.js` | Edit | Add `paused` to `AvatarBridgeStatus` and gate `audioReactiveRunning` |
| `src/extension/popup-controller.js` | Edit | Reflect frozen live-call status, distinguish `"FROZEN"` vs `"OFF"`, fix idle-off copy, hide `#beat-dot` while paused |
| `extension/popup.html` | Edit | Clarify `#pause-btn` tooltip (`"Freeze or resume live feed (P)"`) |
| `extension/options.html` | Edit | Clarify `#options-paused` label (`"Freeze Live Feed"` / `"Pause Live Feed"`) |
| `extension/page-bridge.js` | Rebuild | Rebundled from `src/` via `build-extension.sh` |
| `extension/lib/` | Rebuild | Synced from `src/` via `build-extension.sh` |
| `tests/camera-gpu.test.js` | Edit | Unit tests for `ensureCameraTextureMipmaps()` |
| `tests/avatar-engine.test.js` | Edit | Update paused test and add freeze/unfreeze, camera, passthrough, and privacy-invariant tests |
| `tests/avatar-media-bridge.test.js` | Edit | Test `paused` status reporting, `audioReactiveRunning` gating, and warm camera retention |
| `tests/popup-controller.test.js` | Edit | Test frozen live status copy, `"FROZEN"`/`"OFF"` badge, idle-off copy, and `#beat-dot` suppression |
| `tests/extension-package.test.js` | Edit | Verify updated `#pause-btn` tooltip / `#options-paused` label and synced bundles |

## Verification

### Automated Tests (run manually by Luke)

```bash
./test.sh --check tests/camera-gpu.test.js tests/avatar-engine.test.js tests/avatar-media-bridge.test.js tests/popup-controller.test.js tests/extension-package.test.js
```

Or run the full suite:

```bash
./test.sh --check
```

### Manual Browser Verification

1. Rebuild and reload the unpacked extension, then join a test call (Google Meet, Zoom Web, Jitsi, or a local webcam preview page).
2. **Voice Orb + live mic speaking**: Speak continuously while clicking **Pause** (or pressing `P`) — confirm the live call feed freezes completely (no breathing, pulsing, ripple, or brightness flicker). Speak again, then resume — confirm smooth animation resumes without a jump.
3. **Voice Orb + Enable Camera**: Enable the camera layer, wave in front of the webcam, and click **Pause** — confirm the camera background freezes on the current frame.
   - Toggle **Privacy Blur** ON while paused — confirm the frozen frame blurs without capturing a new live pose.
   - Uncheck **Enable Camera** while paused — confirm the frozen webcam image clears immediately.
4. **Avatar Off (real webcam passthrough)**: Toggle **Avatar Off**, move in front of the webcam, and click **Pause** — confirm the raw webcam freezes dead on the current frame. Leave frozen for 15+ seconds — confirm the call app shows no `"Camera error / disconnected"` alert. Resume — confirm instant live video with no permission re-prompt or black flash.
5. **Popup UI status**: Confirm `#popup-status` reflects frozen live call status while paused, `"OFF"` vs `"FROZEN"` badge states are distinct, and `#beat-dot` stops pulsing while paused.
