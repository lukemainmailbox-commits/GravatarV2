# Fix Pause Button to Freeze Live Feed ("Dropped Connection" Mode) — TDD Implementation Plan

> Specification / natural language plan: [fix-pause-live-feed-freeze.plan.md](./fix-pause-live-feed-freeze.plan.md)

## Goal

Implement [fix-pause-live-feed-freeze.plan.md](./fix-pause-live-feed-freeze.plan.md) using strict **Red -> Green -> Refactor** TDD so the browser extension's Pause button genuinely freezes the live outgoing video call feed across shader avatars, camera-layered avatars, and raw webcam passthrough—while keeping WebRTC streams alive, enforcing camera privacy invariants, and surfacing accurate frozen status in the UI.

## Scope

### In Scope

- **Frozen camera texture mipmap helper** (`src/camera-gpu.js`, `tests/camera-gpu.test.js`): On-demand mipmap generation for toggling Privacy Blur ON while paused without uploading a new live frame.
- **Engine live-feed freeze** (`src/avatar-engine.js`, `tests/avatar-engine.test.js`): Freeze `simTime`, orbit `smooth`, audio polling/analysis/uploads, and camera texture uploads in both `enabled: true` and `enabled: false` paths, while keeping WebRTC frame redraws running and enforcing privacy clear/blur/audio-off invariants.
- **Bridge status & live propagation** (`src/avatar-media-bridge.js`, `tests/avatar-media-bridge.test.js`): Expose `paused` in `AvatarBridgeStatus`, gate `audioReactiveRunning` while paused, and retain the warm physical camera while frozen.
- **Popup & options UI feedback** (`src/extension/popup-controller.js`, `extension/popup.html`, `extension/options.html`, `tests/popup-controller.test.js`, `tests/extension-package.test.js`): Distinct frozen live-call status text, `"FROZEN"` vs `"OFF"` badge labels, `#beat-dot` suppression while paused, and clear tooltips/labels.
- **Extension bundle synchronization** (`extension/page-bridge.js`, `extension/lib/`, `dist/`): Rebuild via `./build-extension.sh --no-xcode` (or `./build-extension.sh`).

### Out of Scope

- Removing `settings.paused` or altering the JSON profile schema (`src/avatar-settings.js`).
- Fake lag/buffering overlay effects.
- Standalone PWA DOM changes (`index.html`).
- Automatic mic muting on pause (pending Luke's confirmation of Open Decision 1 in the spec plan).

---

## Requirements Traceability Matrix

| ID | Requirement / Behavior | TDD Phase | Source File(s) | Target Test File(s) |
| --- | --- | --- | --- | --- |
| `FRZ-1` | `ensureCameraTextureMipmaps(gl, tex)` builds mipmaps on existing `TEXTURE1` pixels without calling `texImage2D` | Phase 1 | `src/camera-gpu.js` | `tests/camera-gpu.test.js` |
| `FRZ-2` | When `settings.paused` is `true` and `settings.enabled` is `true`, engine freezes `u_time`, `u_angles`, `u_audio`, `u_beatPulse`, skips `audioReader()` / `uploadAudioTexture()`, and keeps WebRTC frames pumping | Phase 2 | `src/avatar-engine.js` | `tests/avatar-engine.test.js` |
| `FRZ-3` | When `settings.paused` is `true`, engine skips `uploadCameraTexture()` in both shader-layered and `enabled: false` passthrough modes while enforcing privacy clear, blur mipmaps, cold-start safety, and audio-off clearing | Phase 2 | `src/avatar-engine.js` | `tests/avatar-engine.test.js` |
| `FRZ-4` | `bridge.getStatus()` exposes `paused`, gates `audioReactiveRunning` with `!settings.paused`, propagates `paused` to all active sessions, and keeps physical camera warm | Phase 3 | `src/avatar-media-bridge.js` | `tests/avatar-media-bridge.test.js` |
| `FRZ-5` | Popup & options UI report frozen live call status, distinguish `"FROZEN"` vs `"OFF"` badges, fix idle-off wording, hide `#beat-dot` when paused, and clarify tooltips/labels | Phase 4 | `src/extension/popup-controller.js`, `extension/popup.html`, `extension/options.html` | `tests/popup-controller.test.js`, `tests/extension-package.test.js` |
| `FRZ-6` | `extension/page-bridge.js`, `extension/lib/`, and extension packages stay synced with `src/` and `extension/` | Phase 5 | `extension/page-bridge.js`, `extension/lib/` | `tests/extension-package.test.js` |

---

## TDD Workflow & Harness Rules

1. **Red**: Add failing deterministic `Deno.test` cases for each phase's happy and sad/edge paths before editing production files.
2. **Green**: Make the smallest production edit that satisfies the tested behavior while matching existing codebase conventions.
3. **Refactor**: Keep comments minimal and intent-focused. Do **not** add file header comments to any file, and remove any existing file header comment if you modify a file that has one.
4. **Manual Test Execution**: Per Luke's Coding Harness, do **not** run `deno test` / `./test.sh` automatically; report the updated test file paths so Luke runs them manually.

---

## Ordered Phased TDD Implementation Steps

### Phase 1: Frozen Camera Texture Mipmap Helper (`FRZ-1`)
**Target Source**: `src/camera-gpu.js`
**Target Tests**: `tests/camera-gpu.test.js`

#### Red — Tests to Write First
- **Happy path**:
  - `ensureCameraTextureMipmaps(gl, tex)` binds `gl.TEXTURE1` and `tex`, sets `TEXTURE_MIN_FILTER` to `gl.LINEAR_MIPMAP_LINEAR`, invokes `gl.generateMipmap(gl.TEXTURE_2D)`, returns `true`, and never calls `gl.texImage2D`.
- **Sad / edge paths**:
  - Returns `false` cleanly for `null` / `undefined` texture without touching GL state.
  - Handles a mock/minimal GL context lacking `generateMipmap` safely without throwing (returns `false` or no-ops).

#### Green — Implementation Changes
- Export `ensureCameraTextureMipmaps(gl, tex)` in `src/camera-gpu.js`, reusing `TEXTURE1` binding semantics from `uploadCameraTexture`.

---

### Phase 2: Engine Live-Feed Freeze — Time, Orbit, Audio & Camera Texture (`FRZ-2`, `FRZ-3`)
**Target Source**: `src/avatar-engine.js`
**Target Tests**: `tests/avatar-engine.test.js`

#### Red — Tests to Write First
Update the existing `"settings.paused freezes u_time while passing rawDt to analyzer.update and exposes beatPulse on getStats()"` test (`tests/avatar-engine.test.js:877`) and add deterministic tests for:

- **Happy paths**:
  1. **Audio & time freeze**: Render frames with live `audioReader` while `paused: false` to populate non-zero `u_time`, `u_audio`, and `u_beatPulse`. Set `paused: true` and render multiple frames with different timestamps and changed audio samples:
     - `u_time`, `u_angles`, `u_audio`, and `u_beatPulse` remain identical to the pre-pause frame.
     - `audioReader()` is **not** called while paused.
     - `texSubImage2D` (`uploadAudioTexture`) is **not** called while paused.
     - `drawArrays` and captured video `track.requestFrame()` continue executing each frame (keeping WebRTC healthy under `preserveDrawingBuffer: false`).
  2. **Camera-layer freeze**: Render a live frame with `camera.enabled: true` and a ready `cameraVideo`. Set `paused: true` and render subsequent frames:
     - `texImage2D` (`uploadCameraTexture`) is **not** called while paused.
     - `programs.composite` continues drawing with `u_cameraActive === 1.0` and the cached video dimensions.
  3. **Smooth resume**: Set `paused: false` after a long paused interval (e.g., `+5000ms`):
     - `u_time`, `audioReader()`, `uploadAudioTexture()`, and `uploadCameraTexture()` resume immediately.
     - `dt` stays clamped (no giant time spike beyond `0.1s`).
  4. **Real webcam passthrough freeze (`enabled: false`)**: Render a live frame with `enabled: false` and a ready `cameraVideo`. Set `paused: true` and render subsequent frames:
     - `texImage2D` (`uploadCameraTexture`) is **not** called while paused.
     - `programs.cameraPrep` continues drawing the frozen camera texture and calling `track.requestFrame()`.
- **Sad / edge paths**:
  1. **Privacy invariant (camera disabled while paused)**: With `camera.enabled: true` and a frozen frame present, set `camera.enabled: false` (or `setCameraVideo(null)`) while `paused: true` -> `clearCameraTexture()` executes immediately (resets `TEXTURE1` to 1x1 black pixel) and `composite` stops drawing.
  2. **Privacy blur enabled while frozen**: With `camera.enabled: true`, `camera.blur: false`, and a frozen frame present, set `camera.blur: true` while `paused: true` -> `generateMipmap(TEXTURE_2D)` runs on the existing frozen texture **without** calling `texImage2D` on `cameraVideo`.
  3. **Paused before first camera frame**: Start or render with `paused: true` before any camera frame has ever been uploaded (`cameraTexHasLivePixels === false`) -> does **not** upload a live webcam frame while paused (stays shader-only when `enabled: true`, dark standby when `enabled: false`).
  4. **Audio disabled while paused**: With a non-zero frozen `u_audio` / `u_beatPulse`, set `audio.reactive: false` (or active shader `audioReactive: false`) while `paused: true` -> frozen audio uniforms clear to zero and silence is uploaded so disabling Sound takes effect immediately.

#### Green — Implementation Changes
- In `src/avatar-engine.js`:
  - Import `ensureCameraTextureMipmaps` from `./camera-gpu.js`.
  - Track `frozenFrameAudio`, `cameraTexHasMipmaps`, `lastCameraVideoWidth`, and `lastCameraVideoHeight`.
  - When `settings.paused` is `true`:
    - In `enabled: true`: set `dt = 0`, `smooth = 0`; skip `audioReader()`, `analyzer.update()`, and `uploadAudioTexture()` while reusing `frozenFrameAudio` (clearing to zeros + uploading silence if `!shaderAudioEnabled`); skip `uploadCameraTexture()`, keep `cameraTexHasLivePixels` for `hasFrame`, call `ensureCameraTextureMipmaps()` if `settings.camera.blur && cameraTexHasLivePixels && !cameraTexHasMipmaps`, and still call `clearCameraTexture()` whenever `!camEnabled`.
    - In `enabled: false`: skip `uploadCameraTexture()` when `cameraVideo` is present so `hasLiveCamera` re-draws `cameraTex` when `cameraTexHasLivePixels` is `true`; still call `clearCameraTexture()` when `!cameraVideo`.
  - Always complete the draw pass and `finishFrame(safeNow)` so WebRTC streams never stall or blank.

---

### Phase 3: Bridge Status & Live Call Propagation (`FRZ-4`)
**Target Source**: `src/avatar-media-bridge.js`
**Target Tests**: `tests/avatar-media-bridge.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - `bridge.getStatus().paused` tracks `settings.paused` (`false` -> `true` -> `false`).
  - `bridge.updateSettings({ paused: true })` propagates `paused: true` to all active `VideoSession` engines.
  - `audioReactiveRunning` switches from `true` to `false` when `paused: true` (even with a live running audio pipeline) and returns to `true` when resumed.
  - Shared physical camera stream stays warm while `paused: true` so unfreezing does not trigger a new `rawGetUserMedia` call or permission prompt.
- **Sad / edge paths**:
  - Pausing with zero active video sessions still reports `paused: true` and `activeVideoSessions: 0`.
  - Pausing while `enabled: false` (real webcam passthrough) propagates `paused: true` to active passthrough sessions without tearing down the shared camera.

#### Green — Implementation Changes
- In `src/avatar-media-bridge.js`:
  - Add `@property {boolean} paused` to `AvatarBridgeStatus` typedef.
  - Include `paused: settings.paused` in `getStatus()`.
  - Gate `audioReactiveRunning` with `!settings.paused`.
  - Keep `needsPhysicalCamera()` unchanged.

---

### Phase 4: Popup & Options UI Feedback (`FRZ-5`)
**Target Source**: `src/extension/popup-controller.js`, `extension/popup.html`, `extension/options.html`
**Target Tests**: `tests/popup-controller.test.js`, `tests/extension-package.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - In `tests/popup-controller.test.js`:
    - When `queryActiveTabStatus()` returns active sessions with `paused: true` and `enabled: true`, `#popup-status` reports frozen live call wording (e.g., matching `/Feed frozen in call/i`).
    - When `queryActiveTabStatus()` returns active sessions with `paused: true` and `enabled: false` (passthrough), `#popup-status` reports `"Live feed frozen (real camera)"` (or matching `/frozen.*camera/i`).
    - `#preview-paused-badge` displays `"FROZEN"` when `settings.paused` is `true` and `"OFF"` when `!settings.enabled && !settings.paused`.
    - Update the existing Pause + beat dot test (`tests/popup-controller.test.js:1296`) so `#beat-dot` stays hidden while `settings.paused` is `true` and resumes pulsing when `paused` is toggled back to `false` during live audio.
  - In `tests/extension-package.test.js`:
    - Verify `#pause-btn` tooltip mentions freezing/resuming the live feed and `#options-paused` label reflects freezing/pausing the live feed.
- **Sad / edge paths**:
  - When `queryActiveTabStatus()` returns an idle disabled tab (`!s.enabled`, 0 active sessions), `#popup-status` displays `"Avatar off on active tab"` instead of `"Avatar paused on active tab"`.
  - Standalone preview (no injected call tab) toggles `paused` cleanly without throwing or displaying misleading live-call status.

#### Green — Implementation Changes
- In `src/extension/popup-controller.js`:
  - Update `updateBeatDot()` to return `false`/hide when `settings.paused` is `true`.
  - Update `syncUI()` to set `#preview-paused-badge.textContent = settings.paused ? "FROZEN" : "OFF"`.
  - Update `refreshTabStatus()` to report frozen live-call status (avatar and real-camera passthrough) and fix `"Avatar off on active tab"`.
- In `extension/popup.html` and `extension/options.html`:
  - Update `#pause-btn` `title` to `"Freeze or resume live feed (P)"`.
  - Update `#options-paused` label to `"Freeze Live Feed"`.

---

### Phase 5: Rebuild & Sync Extension Artifacts (`FRZ-6`)
**Target Artifacts**: `extension/page-bridge.js`, `extension/lib/`, `dist/{cws,firefox,safari}`
**Target Tests**: `tests/extension-package.test.js`

#### Steps
- Run `./build-extension.sh --no-xcode` (or `./build-extension.sh`) so `extension/page-bridge.js`, `extension/lib/`, and packaged extension bundles match `src/` and `extension/`.

---

## Files & Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `src/camera-gpu.js` | Edit | Add `ensureCameraTextureMipmaps(gl, tex)` |
| `src/avatar-engine.js` | Edit | Freeze `simTime`, orbit `smooth`, audio polling/uploads, and camera texture uploads while enforcing privacy invariants |
| `src/avatar-media-bridge.js` | Edit | Expose `paused` in `getStatus()` and gate `audioReactiveRunning` |
| `src/extension/popup-controller.js` | Edit | Update `refreshTabStatus()`, `syncUI()`, and `updateBeatDot()` |
| `extension/popup.html` | Edit | Update `#pause-btn` tooltip |
| `extension/options.html` | Edit | Update `#options-paused` label |
| `extension/page-bridge.js` | Rebuild | Rebundled via `build-extension.sh` |
| `extension/lib/` | Rebuild | Synced via `build-extension.sh` |
| `tests/camera-gpu.test.js` | Edit | Tests for `ensureCameraTextureMipmaps()` |
| `tests/avatar-engine.test.js` | Edit | Tests for time/orbit/audio/camera/passthrough freeze and privacy invariants |
| `tests/avatar-media-bridge.test.js` | Edit | Tests for bridge `paused` status and warm camera retention |
| `tests/popup-controller.test.js` | Edit | Tests for frozen live status, `"FROZEN"`/`"OFF"` badge, and `#beat-dot` suppression |
| `tests/extension-package.test.js` | Edit | Tests for updated labels/tooltips and synced bundles |

---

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

1. Confirm live-call freeze works across Voice Orb + live mic, Voice Orb + camera layer (including Privacy Blur toggle and camera-off clear while paused), and Avatar Off real-webcam passthrough.
2. Confirm WebRTC call apps show no camera-disconnect errors while frozen for 15+ seconds and unfreezing is instant with no permission re-prompt.
3. Confirm `#popup-status`, `#preview-paused-badge`, and `#beat-dot` reflect paused/frozen vs. off vs. live states accurately.
