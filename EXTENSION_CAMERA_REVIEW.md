# Code Review: Browser Extension Camera Capture Pipeline (Pre-Shader)

## Scope & Executive Summary

This review audits **only** the code responsible for capturing the user's physical camera feed and delivering decoded video frames up to (but not including) shader compositing in the browser extension, contrasted with the working local web app. No files were modified during this review.

### Reviewed Components
- **Local App (Reference Implementation)**:
  - `index.html` (`createCameraCaptureController`, `cameraCapture.getFrame()`, `uploadCameraTexture`, `computeFrameCameraUniforms`)
  - `src/camera-capture.js`
  - `src/camera-gpu.js`
- **Extension Call-Tab Bridge (`MAIN` & `ISOLATED` worlds)**:
  - `src/avatar-media-bridge.js` (bundled into `extension/page-bridge.js` via `scripts/build-extension.js`)
  - `src/extension/page-bridge-entry.js`
  - `extension/content-script.js`
  - `src/avatar-settings.js`
  - `src/avatar-engine.js`
- **Extension Popup Preview**:
  - `extension/popup.js`
  - `extension/popup.html`
  - `extension/lib/camera-capture.js` (exact copy of `src/camera-capture.js`)

### Why the Local App Works While the Extension Fails
The local app captures the webcam using a single dedicated `createCameraCaptureController` (`src/camera-capture.js`) triggered directly from a user click, using clean explicit constraints (`DEFAULT_VIDEO_CONSTRAINTS`), gating each frame with `cameraCapture.getFrame()` (`readyState >= 2 && videoWidth > 0 && videoHeight > 0`), handling track `ended` events, and surfacing errors in `#camera-status`.

By contrast, `scripts/build-extension.js` (`PAGE_BRIDGE_GRAPH`) does **not** include `src/camera-capture.js` in the `MAIN`-world `extension/page-bridge.js` bundle. Instead, `src/avatar-media-bridge.js` re-implements camera capture inline inside `VideoSession.syncCamera()` with several critical defects around constraint forwarding, DOM visibility/decode throttling, settings hydration races, missing track lifecycle listeners, and silent exception swallowing. The popup preview (`extension/popup.js`) also uses `createCameraCaptureController` incorrectly.

---

## Side-by-Side Comparison

| Aspect | Local App (`index.html` + `src/camera-capture.js`) | Extension Call-Tab Bridge (`src/avatar-media-bridge.js` + `src/avatar-engine.js`) | Extension Popup Preview (`extension/popup.js` + `src/camera-capture.js`) |
| --- | --- | --- | --- |
| **Constraints passed to `getUserMedia`** | Explicit `DEFAULT_VIDEO_CONSTRAINTS` (`1280×720`, `facingMode: "user"` or `{ exact: deviceId }`). | Forwards call-app `originalVideoConstraint` after partial `stripVirtualDeviceId` (`src/avatar-media-bridge.js:403-410`). | Explicit `DEFAULT_VIDEO_CONSTRAINTS` via `cameraCapture.startCamera()`. |
| **`<video>` DOM attachment** | Detached `<video>` in memory (`defaultCreateVideoElement`), works in Chromium foreground tabs. | Mounted inside `hiddenHost` (`position: fixed; left: -9999px; top: -9999px; width: 1px; height: 1px; opacity: 0.001`) cached once (`src/avatar-media-bridge.js:243-272`). | Detached `<video>` in memory; never mounted in DOM (`src/camera-capture.js:107-117`). |
| **Frame-readiness gate before WebGL upload** | `cameraCapture.getFrame()` checks `active`, `stream`, `readyState >= 2`, `videoWidth > 0`, `videoHeight > 0` (`src/camera-capture.js:339-351`). | `setCameraVideo(videoEl)` passes raw element immediately after `play()` (`src/avatar-media-bridge.js:424-433`); `avatar-engine.js:398-411` relies only on `uploadCameraTexture` checking `readyState`. | `onStateChange` calls `getFrame()` immediately after `play()` before frames decode (`extension/popup.js:100-103`), then polls every `250ms` (`extension/popup.js:457-465`). |
| **Hardware track `ended` handling** | `videoTrack.addEventListener("ended", ...)` stops stream and resets state (`src/camera-capture.js:313-319`). | None. Dead track leaves `hardwareCamStream` non-null (`src/avatar-media-bridge.js:431-434`). | Handled in `camera-capture.js`, though `popup.js:459-462` only updates `engine` on `onStateChange` or `250ms` interval. |
| **Concurrent video requests** | Single controller; `startCamera()` calls `await stop()` first (`src/camera-capture.js:244`). | Each `VideoSession` independently opens `rawGetUserMedia` with no shared camera stream (`src/avatar-media-bridge.js:357-441`). | Single controller in popup. |
| **Error visibility & fallbacks** | `formatCameraError(err)` maps errors to `#camera-status` (`src/camera-capture.js:82-99`). | Bare `catch {}` swallows all errors silently with no constraint fallback (`src/avatar-media-bridge.js:435-438`). | Shows `res.error` in `#popup-error` (`extension/popup.js:316-318`). |
| **WebGL upload error resilience** | `render()` executes in `requestAnimationFrame` (`index.html:2665-2682`). | `renderFrame()` runs before `requestAnimationFrame(tickRaf)`; uncaught `texImage2D` error permanently stops the loop (`src/avatar-engine.js:544-556`). | Same `createAvatarEngine` loop (`extension/popup.js:450-455`). |

---

## Critical Findings

### 1. Off-screen `1×1` `hiddenHost` triggers browser video-decode throttling and SPA DOM orphaning
- **Locations**: `src/avatar-media-bridge.js:243-272`, `src/avatar-media-bridge.js:292-310`
- **What happens**:
  `mountHiddenElement(el)` creates a single `hiddenHost` `<div>` styled with:
  ```js
  hiddenHost.style.position = "fixed";
  hiddenHost.style.left = "-9999px";
  hiddenHost.style.top = "-9999px";
  hiddenHost.style.width = "1px";
  hiddenHost.style.height = "1px";
  hiddenHost.style.opacity = "0.001";
  ```
  1. **Viewport culling / decode throttling**: Modern Chromium and WebKit intersection/visibility heuristics classify elements completely outside the viewport (`left: -9999px; top: -9999px`) as non-visible. Browsers can suspend or aggressively throttle `<video>` frame decoding for off-viewport elements, causing `videoEl.readyState` to stall below `2` or `texImage2D` to upload stale/unchanged frames.
  2. **Stale `hiddenHost` reference after `document_start` hydration**: `page-bridge.js` runs at `"run_at": "document_start"` (`extension/manifest.json:47`). If `hiddenHost` is appended to `document.documentElement` (before `document.body` exists) or into a framework root that an SPA (Google Meet, Discord, Teams, Zoom) clears/replaces during initial render, `hiddenHost` remains truthy in closure state without checking `hiddenHost.isConnected`, so all future `<video>` and `<canvas>` elements are appended to a detached DOM subtree.

### 2. Call-app `originalVideoConstraint` is forwarded with incomplete sanitization and silent error swallowing
- **Locations**: `src/avatar-media-bridge.js:84-121`, `src/avatar-media-bridge.js:402-438`, `src/avatar-media-bridge.js:554-570`, `scripts/build-extension.js:18-29`
- **What happens**:
  1. In `VideoSession.syncCamera()` (`src/avatar-media-bridge.js:403-410`), the bridge passes the call app's `originalVideoConstraint` directly into `rawGetUserMedia` instead of using safe `DEFAULT_VIDEO_CONSTRAINTS`:
     ```js
     const cleanedVideo = stripVirtualDeviceId(
       session.originalVideoConstraint,
       VIRTUAL_CAMERA_ID
     );
     const camStream = await rawGetUserMedia({
       video: cleanedVideo || true,
       audio: false,
     });
     ```
  2. `extractRequestedDeviceId()` and `stripVirtualDeviceId()` (`src/avatar-media-bridge.js:84-121`) only inspect top-level `trackConstraint.deviceId`. They miss `advanced: [{ deviceId }]`, `mandatory.sourceId` / `mandatory.deviceId`, `optional: [{ sourceId }]`, and top-level `sourceId`. They also never strip `groupId` even though `enumerateDevices()` advertises `groupId: "shader-avatar-group"` (`src/avatar-media-bridge.js:557`). When a call app sends `{ deviceId: ..., groupId: { exact: "shader-avatar-group" } }` or `advanced` constraints referencing `shader-avatar-cam`, `rawGetUserMedia` receives the virtual constraint and rejects with `OverconstrainedError`.
  3. **No fallback constraints & silent failure**: Tight platform constraints (e.g., exact frame rates/resolutions or another virtual camera constraint) or residual virtual IDs throw inside `try { ... } catch { ... }` (`src/avatar-media-bridge.js:435-438`), which silently falls back to `session.engine.setCameraVideo(null)` with **no retry** using `{ width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" }` and **no error state** exposed to `getStatus()`.
  4. **Duplication gap**: `scripts/build-extension.js:18-29` omits `src/camera-capture.js` from `PAGE_BRIDGE_GRAPH`, so none of `camera-capture.js`'s constraint normalization or error handling is shared with the call-tab bridge.

### 3. Async `SETTINGS_REQUEST` race at `document_start` and user-gesture loss on delayed `syncCamera()`
- **Locations**: `src/avatar-settings.js:119-125`, `src/extension/page-bridge-entry.js:53-83`, `extension/content-script.js:39-53, 88-90, 115-117`, `src/avatar-media-bridge.js:382-465`
- **What happens**:
  1. `page-bridge.js` initializes with `DEFAULT_AVATAR_SETTINGS`, where `camera.enabled` defaults to `false` (`src/avatar-settings.js:120`).
  2. Stored user settings (`camera.enabled: true`) are fetched asynchronously across worlds: `page-bridge-entry.js` posts `SETTINGS_REQUEST` (`line 82`) -> `content-script.js` calls `pushStoredSettings()` (`line 90`) -> `await area.get(STORAGE_KEY)` (`line 44`) -> `SETTINGS_UPDATE` message back to `page-bridge-entry.js`.
  3. If the call page invokes `navigator.mediaDevices.getUserMedia()` before that async round-trip completes, `createVideoSession()` runs with `settings.camera.enabled === false` and skips opening the physical webcam.
  4. When `SETTINGS_UPDATE` arrives moments later (or when the user toggles camera on in the popup), `updateSettings()` calls `session.syncCamera()` asynchronously outside any user activation/gesture on the call tab. In browsers/contexts that require user activation for `getUserMedia()` or `videoEl.play()`, the delayed `rawGetUserMedia` or `play()` rejects and is silently swallowed by `catch {}` (`src/avatar-media-bridge.js:435-438`).

### 4. Extension popup preview camera capture mounts nothing, binds `null` before first decoded frame, and conflates test vs. call camera settings
- **Locations**: `extension/popup.js:96-105`, `extension/popup.js:277-279`, `extension/popup.js:310-322`, `extension/popup.js:457-465`, `src/camera-capture.js:107-117`
- **What happens**:
  1. In `extension/popup.js:96-105`, `createCameraCaptureController`'s `onStateChange` runs synchronously when `startCamera()` sets `active = true` right after `await video.play()`. At that moment `video.readyState` is often still `< 2` (or `videoWidth === 0`), so `cameraCapture.getFrame()` returns `null` (`src/camera-capture.js:339-341`), setting `engine.setCameraVideo(null)` until the `250ms` polling `setInterval` (`extension/popup.js:457-465`) eventually picks up a decoded frame.
  2. Unlike `avatar-media-bridge.js`, `src/camera-capture.js:107-117` creates an unmounted `<video>` (`document.createElement("video")` without appending to the document), which can stall frame decoding in WebKit/Safari extension popups.
  3. Clicking **Enable Camera** (`#cam-enabled`, `extension/popup.js:277-279`) updates `settings.camera.enabled` for call tabs without starting `cameraCapture` in the popup preview, whereas clicking **Test Camera** (`#test-cam-btn`, `extension/popup.js:310-322`) mutates the global persisted `settings.camera.enabled = true` (`line 320`) and never restores it when stopped (`lines 312-315`).

---

## High Findings

### 5. Concurrent `VideoSession`s open duplicate physical cameras, and hardware track `ended` events are never handled
- **Locations**: `src/avatar-media-bridge.js:357-441` (compare with `src/camera-capture.js:313-319`)
- **What happens**:
  1. WebRTC call apps routinely call `getUserMedia` multiple times (lobby preview, device test, main peer connection, screen/PIP switch). `createVideoSession()` opens a separate `rawGetUserMedia` physical webcam stream for every `VideoSession`. On OS/drivers that do not allow concurrent webcam access (or when a preview session closes while a hardware stream is starting), `rawGetUserMedia` can fail with `NotReadableError` / `AbortError`.
  2. `syncCamera()` never attaches an `"ended"` (or `"mute"` / `"unmute"`) listener to `camStream.getVideoTracks()[0]`. If the OS revokes the camera, the user unplugs/replugs a USB webcam, or another process preempts it, `session.hardwareCamStream` remains non-null, `if (session.hardwareCamStream || session.hardwareCamPending) return;` (`src/avatar-media-bridge.js:397`) permanently blocks re-acquisition, and `getStatus()` continues reporting `cameraLayerRunning: true`.

### 6. `createVideoSession` blocks `getUserMedia()` on `syncCamera()`, omits video-track checks, and ignores frame readiness
- **Locations**: `src/avatar-media-bridge.js:407-434`, `src/avatar-media-bridge.js:463-466`, `src/avatar-media-bridge.js:628-648`
- **What happens**:
  1. `getUserMedia()` awaits `createAudioSession` and then `createVideoSession`, which awaits `session.syncCamera()` (including `rawGetUserMedia` + `await videoEl.play()`) **before** returning the `MediaStream` to the call app (`src/avatar-media-bridge.js:463-466`). If `videoEl.play()` stalls in an off-screen/background frame, the call app's `getUserMedia()` promise hangs or times out.
  2. Unlike `src/camera-capture.js:278-285`, `syncCamera()` does not check `camStream.getVideoTracks().length === 0` before assigning `videoEl.srcObject = camStream`.
  3. Calling `videoEl.play()` and passing `videoEl` to `session.engine.setCameraVideo(videoEl)` does not guarantee decoded pixels are ready (`readyState >= 2`, `videoWidth > 0`); until then `uploadCameraTexture` returns `false`, causing `frameCamera.active` to remain `false` even though `cameraLayerRunning` is `true`.

### 7. Uncaught `uploadCameraTexture` (`gl.texImage2D` / `generateMipmap`) exceptions permanently terminate the WebGL2 render loop
- **Locations**: `src/avatar-engine.js:396-411`, `src/avatar-engine.js:534-556`, `src/camera-gpu.js:111-139`
- **What happens**:
  1. In `src/avatar-engine.js:398-400`, `uploadCameraTexture(gl, cameraTex, cameraVideo, settings.camera.blur)` is called with no `try/catch` and no check that the `<video>` source track is still live (`readyState` can momentarily report `>= 2` during stream transition or GPU context loss/tainting).
  2. In `tickRaf(now)` (`src/avatar-engine.js:553-555`), `renderFrame(now)` is called **before** scheduling the next `requestAnimationFrame(tickRaf)`:
     ```js
     renderFrame(now);
     }
     rafId = requestAnimationFrame(tickRaf);
     ```
     If `gl.texImage2D` or `gl.generateMipmap` throws (e.g., transient invalid video state, unsupported NPOT/external texture condition, or cross-origin/security error), `tickRaf` throws before line 555 and the avatar render loop stops permanently (the canvas freezes).

---

## Medium Findings

### 8. Rapid `camera.enabled` toggle race while `hardwareCamPending === true` can strand camera capture OFF
- **Location**: `src/avatar-media-bridge.js:382-441`
- **What happens**:
  `syncCamera()` guards concurrent entry with `if (session.hardwareCamStream || session.hardwareCamPending) return;` (`line 397`). If the user toggles `camera.enabled` `true` -> `false` -> `true` while the initial `rawGetUserMedia` is still awaiting permission or camera warm-up:
  - The second `true` call hits `hardwareCamPending === true` and returns immediately without queuing a re-sync.
  - When `rawGetUserMedia` or `videoEl.play()` finishes, if `settings.camera.enabled` was observed as `false` at line 411/427 (or if the user toggled faster than `play()`), the stream is torn down and `hardwareCamPending` resets to `false` in `finally` with no follow-up `syncCamera()` retry, leaving the camera off while `settings.camera.enabled` is `true`.

### 9. Zero camera error observability in popup status and no physical camera device selector
- **Locations**: `extension/popup.js:185-206`, `extension/popup.html:176-208`, `src/avatar-media-bridge.js:51-59`, `src/avatar-media-bridge.js:435-438`
- **What happens**:
  - `AvatarBridgeStatus` (`src/avatar-media-bridge.js:51-59`) exposes `cameraLayerRunning`, but `popup.js` (`refreshTabStatus()`, lines 185–206) never displays whether the camera layer is actually running, and no `cameraError` field is recorded when `rawGetUserMedia` or `play()` fails. Users see no indication that hardware camera capture failed on the call tab.
  - Unlike the local app (`#camera-device` in `index.html`), the extension exposes no physical camera `deviceId` selector in `popup.html` / `avatar-settings.js`. On machines with multiple cameras (e.g., Continuity Camera, OBS Virtual Camera, Studio Display, built-in FaceTime HD), `syncCamera()` may open an unintended or unavailable camera whenever `originalVideoConstraint` is generic (`video: true`).

---

## Advisory Remediation Order

1. **Sanitize all constraint formats & add safe fallback (`src/avatar-media-bridge.js`)**: Extend `extractRequestedDeviceId` / `stripVirtualDeviceId` to cover `sourceId`, `groupId`, `advanced`, `mandatory`, and `optional`; fall back to `DEFAULT_VIDEO_CONSTRAINTS` if forwarding `originalVideoConstraint` throws `OverconstrainedError`; validate `camStream.getVideoTracks().length > 0`; and record `lastCameraError` in `AvatarBridgeStatus`.
2. **Fix off-screen `<video>` placement & `hiddenHost.isConnected` (`src/avatar-media-bridge.js`)**: Keep `hiddenHost` within the viewport (e.g., `left: 0; top: 0; width: 2px; height: 2px; opacity: 0.001; pointer-events: none; z-index: -1`) and re-attach if `!hiddenHost.isConnected` so browsers decode video frames reliably across SPA DOM updates.
3. **Share one physical camera controller/stream across sessions & track `ended` events (`src/avatar-media-bridge.js`)**: Reuse `src/camera-capture.js` (or mirror its `ended` listener + shared stream lifecycle) and handle `hardwareCamPending` re-sync when `settings.camera.enabled` changes mid-flight.
4. **Harden `avatar-engine.js` & `popup.js`**: Guard `uploadCameraTexture` in `try/catch` and schedule `requestAnimationFrame(tickRaf)` safely; in `popup.js`, mount the preview `<video>` or bind via `loadeddata`/`playing` events instead of relying on immediate `getFrame()` + polling, and decouple **Test Camera** from global `settings.camera.enabled`.
5. **Fix `document_start` settings hydration**: Consider persisting/reading fast initial settings or cleanly re-syncing `syncCamera()` when `SETTINGS_UPDATE` arrives with `lastCameraError` feedback if a user gesture is required.

---

## Verification Checklist (Reproducing Locally vs. Extension)
- Load the unpacked extension in Chrome/Safari and join a test WebRTC call page (`https://meet.google.com` or a local HTTPS `getUserMedia` test harness).
- Inspect `document.querySelector('[data-shader-avatar-host]')` in DevTools Console: check `isConnected`, bounding rect (`left: -9999px`), and `<video>` `readyState`, `videoWidth`, `videoHeight`, and `srcObject.getVideoTracks()[0]?.readyState`.
- Inspect `chrome.storage.sync.get("shaderAvatarSettings")` vs. `getUserMedia` call timing at page load to confirm whether `SETTINGS_UPDATE` arrived after the call page acquired its stream.
- Open the extension popup, toggle **Enable Camera** vs. **Test Camera**, and check whether `cameraCapture.getFrame()` returned `null` during `onStateChange`.
