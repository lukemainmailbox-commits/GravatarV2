# Code Review & Architecture Analysis: Extension On/Off Switch Requires Page Refresh

## Executive Summary

Toggling the **Avatar On / Avatar Off** button (`#enabled-btn`) in the extension popup (or the `Enabled` checkbox in `options.html`) updates the popup UI, toolbar badge (`"ON"` / `""`), and `chrome.storage` immediately, and delivers a `SETTINGS_UPDATE` message to the active tab's `MAIN`-world `page-bridge.js`. However, **active browser video calls do not switch between the shader avatar and the real camera/microphone until the user refreshes the page**.

The root cause is not a broken message bus—it is a **two-sided session lifecycle gap** in `src/avatar-media-bridge.js`:

1. **`OFF → ON` mid-call**: When `settings.enabled === false`, `getUserMedia()` skips interception completely and returns the raw browser `MediaStream` directly. The bridge holds zero handles to the call's video or audio tracks, so clicking **Avatar On** later loops over empty `videoSessions` and `audioSessions` sets with nothing to activate.
2. **`ON → OFF` mid-call**: When `settings.enabled` transitions to `false`, `updateSettings()` destructively disposes every active `videoSessions` and `audioSessions` entry. It removes the `<canvas>` and stops the `AvatarEngine` (freezing the last rendered frame in WebRTC because `session.outTrack.stop()` is not even called) and calls `pipeline.dispose()`, which stops the live physical microphone track via `ownsInputTracks: true`. Instead of reverting the call to the real webcam and mic, it breaks or freezes the call's media tracks and leaves no sessions alive if the user toggles back **ON**.

The recommended fix is a **Hybrid Persistent Switchable Track architecture**:
- Keep `"replace"`-mode video wrapped in a persistent, switchable `CanvasCaptureMediaStreamTrack` that renders raw, unblurred, unmirrored webcam frames via `CAMERA_PREP_FRAGMENT_SHADER` when `enabled === false` and switches live to the active GLSL avatar shader when `enabled === true`.
- Make the audio pipeline **non-destructive and lazy**: keep the hardware `inputTrack` alive across `ON ↔ OFF` transitions, return the native mic track in passthrough, and bypass/re-attach analysis and conditioning without stopping the call's mic.
- Keep `"virtual-device"` mode non-intercepting when `enabled === false`, and dispatch a `devicechange` event on `navigator.mediaDevices` whenever `enabled` changes so call apps refresh their device pickers without a page reload.

---

## End-to-End Trace of the Current Toggle Flow

```mermaid
sequenceDiagram
    participant User
    participant Popup as "Popup (popup-controller.js)"
    participant Storage as "WebExtension Storage (webext-api.js)"
    participant CS as "Content Script (content-script.js)"
    participant PB as "Page Bridge (page-bridge-entry.js)"
    participant Bridge as "Media Bridge (avatar-media-bridge.js)"
    participant Call as "Call App (WebRTC PeerConnection)"

    User->>Popup: "Click #enabled-btn (On ↔ Off)"
    Popup->>Popup: "applyPatch({ enabled: !settings.enabled })"
    Popup->>Storage: "saveStoredAvatarSettings() writes local + sync"
    Storage-->>CS: "storage.onChanged (fires for local + sync)"
    CS->>PB: "MessagePort SETTINGS_UPDATE (sent twice per click)"
    PB->>Bridge: "bridge.updateSettings(payload)"

    alt "Was OFF -> Now ON"
        Bridge->>Bridge: "videoSessions.size === 0, audioSessions.size === 0"
        Note over Bridge,Call: "No wrapped tracks exist; raw gUM stream untouched until refresh"
    else "Was ON -> Now OFF"
        Bridge->>Bridge: "session.dispose() + entry.dispose()"
        Bridge->>Call: "Canvas loop stops (frozen frame); hw mic track stopped!"
        Note over Bridge,Call: "Call does not re-acquire webcam/mic until refresh"
    end
```

### Scenario Matrix: Current vs. Expected Behavior

| User Action / Scenario | What Currently Happens | Why | Expected Behavior |
| --- | --- | --- | --- |
| **Join call `ON`, click `Avatar Off`** | Video freezes on last shader frame; mic stops transmitting (or goes dead if `"passthrough"`/`"studio"`). | `updateSettings({ enabled: false })` disposes `AvatarEngine` (leaving `outTrack` open with no frames) and disposes `AvatarAudioPipeline` with `ownsInputTracks: true`. | Call video seamlessly switches to raw physical webcam (if permitted); mic stays live in clean passthrough; hardware camera LED turns on only while needed. |
| **Join call `OFF`, click `Avatar On`** | Popup pill/badge say `"ON"`, `#popup-status` says `"Avatar armed..."`, but call keeps sending raw webcam/mic. | `getUserMedia()` bypassed the bridge (`rawGetUserMedia`), leaving `videoSessions` and `audioSessions` empty. | Call video immediately switches from physical webcam to the active GLSL avatar (and releases physical webcam if `camera.enabled === false`), with audio reactivity active if enabled. |
| **Join `ON` → click `Off` → click `On`** | Call freezes/breaks on `Off` and stays broken on `On` until refresh. | Destructive teardown emptied `videoSessions` and `audioSessions`, so turning back `On` finds no sessions to restore. | Unlimited live `ON ↔ OFF` round-trips mid-call without dropping or refreshing WebRTC connections. |
| **`Virtual Device Only` mode toggle** | Already-open call pickers keep stale device list; switching `OFF` while virtual device is active kills the stream. | `enumerateDevices()` omits virtual IDs when `enabled === false`, but no `devicechange` event fires; active sessions are still torn down destructively. | `navigator.mediaDevices` dispatches `devicechange` when `enabled` toggles so apps refresh device pickers; active virtual-device calls handle disable cleanly or surface clear state. |
| **Tab opened before extension install/reload** | Popup reports `"Not injected on this tab"`. | Content scripts (`manifest.json:44-70`) only inject automatically on navigation (`document_start`). | Genuine one-time tab reload required (distinct from live `On/Off` toggling on an already-injected tab). |

---

## Detailed Root Cause Analysis

### Cause 1: Destructive `ON → OFF` Teardown Freezes Video and Kills the Microphone

In `src/avatar-media-bridge.js:1236-1250`, `updateSettings()` treats `settings.enabled === false` as an instruction to destroy all active call sessions:

```js
// src/avatar-media-bridge.js:1239-1250
if (!settings.enabled) {
  for (const session of [...videoSessions]) {
    session.dispose();
  }
  for (const entry of [...audioSessions]) {
    await entry.dispose();
  }
  primaryAudioPipeline = null;
  syncAudioReaderAcrossVideos();
  emitStatus();
  return getSettings();
}
```

This fails in two severe ways:

1. **Video freezes on the last avatar frame instead of restoring the webcam**:
   - `session.dispose()` (`src/avatar-media-bridge.js:895-913`) deletes the session from `videoSessions`, clears `cameraVideo`, disposes `session.engine` (stopping its `requestAnimationFrame` / background `setInterval` loop), removes the `<canvas>`, and tears down the shared physical camera.
   - It never stops `session.outTrack` (though stopping `outTrack` would only replace a frozen frame with a black/ended-camera error in WebRTC). Because WebRTC call applications (Google Meet, Zoom, Discord, Teams) hold the `MediaStreamTrack` originally returned by `getUserMedia()`, they do **not** automatically re-call `getUserMedia()` to re-acquire the physical camera when the extension tears down its engine.
2. **Microphone audio is killed mid-call**:
   - `createAudioSession()` (`src/avatar-media-bridge.js:999-1004`) constructs `createAvatarAudioPipeline(micStream, { ..., ownsInputTracks: true })`.
   - In `"passthrough"` mode (`src/avatar-audio-pipeline.js:139, 255-256`), the pipeline's outgoing stream wraps the physical `inputTrack` directly for WebRTC AEC safety.
   - Calling `await entry.dispose()` invokes `pipeline.dispose()` (`src/avatar-audio-pipeline.js:536-544`), which stops every track on `inputStream` (`track.stop()`). Toggling **Avatar Off** mid-call literally **kills the user's live microphone** until they refresh or manually re-select their mic.

### Cause 2: Unwrapped `OFF → ON` Bypass Leaves Zero Handles to Active Streams

In `src/avatar-media-bridge.js:212-236`, both interception predicates short-circuit to `false` when `!settings.enabled`:

```js
// src/avatar-media-bridge.js:212-236
export function shouldInterceptVideo(constraints, settings) {
  if (!constraints || !constraints.video) return false;
  if (!settings.enabled) return false;
  ...
}

export function shouldInterceptAudio(constraints, settings) {
  if (!constraints || !constraints.audio) return false;
  if (!settings.enabled) return false;
  ...
}
```

When the user joins a call while the extension is toggled **Off**, `getUserMedia()` (`src/avatar-media-bridge.js:1112-1118`) sees `interceptVideo === false` and `interceptAudio === false`, and returns `rawGetUserMedia(constraints)` directly.

The bridge retains no wrapper, no `CanvasCaptureMediaStreamTrack`, and no audio pipeline reference. When the user later clicks **Avatar On**, `content-script.js` delivers `SETTINGS_UPDATE` (`{ enabled: true }`) to `bridge.updateSettings()`, which iterates over empty `videoSessions` (`size === 0`) and `audioSessions` (`size === 0`) (`src/avatar-media-bridge.js:1252-1278`). The active call continues streaming the raw webcam and microphone until the page is refreshed and the call app invokes `getUserMedia()` again.

### Cause 3: `ON → OFF → ON` Cannot Recover Without a Refresh

Because Cause 1 empties `videoSessions` and `audioSessions` on `ON → OFF`, toggling back **ON** immediately hits Cause 2: there are no remaining sessions to re-enable. The button is effectively a one-way latch per page load.

### Cause 4: Missing `devicechange` Event on `navigator.mediaDevices`

`enumerateDevices()` (`src/avatar-media-bridge.js:1052-1102`) dynamically hides `VIRTUAL_CAMERA_ID` (`"shader-avatar-cam"`) and `VIRTUAL_MIC_ID` (`"shader-avatar-mic"`) when `settings.enabled === false` and includes them when `settings.enabled === true`. However, `updateSettings()` never dispatches a `"devicechange"` event on `mediaDevices` (or registered listeners) when `enabled` changes. Call apps that cache device lists in their settings UI only discover that virtual devices appeared or disappeared after a page reload.

### Cause 5: Supporting & Compounding Issues Along the Toggle Path

1. **Duplicate `SETTINGS_UPDATE` delivery on every toggle**:
   - `saveStoredAvatarSettings()` (`src/extension/webext-api.js:188-207`) writes the same `_updatedAt` timestamp to both `storage.local` and `storage.sync`.
   - `extension/content-script.js:128-136` guards updates with `if (stamp < latestObservedStamp) return;` (strict `<`, whereas `subscribeAvatarSettingsChanges` in `webext-api.js:241` uses the same `<` check). Because both storage areas fire `storage.onChanged` with the same `stamp`, `content-script.js` sends two `SETTINGS_UPDATE` messages per click, causing `bridge.updateSettings()` to run twice.
   - **Pitfall to avoid**: Naively changing `<` to `<=` in `content-script.js:132` would break initial hydration: `content-script.js:305` calls `pushStoredSettings()` at script load (setting `latestObservedStamp = T`), and when `page-bridge.js` finishes booting and sends `SETTINGS_REQUEST` (`extension/content-script.js:233-237`), the reply would be dropped because `T <= T`. Deduplication must either pass `{ force: true }` on `SETTINGS_REQUEST` or dedupe `storage.onChanged` separately.
2. **Popup preview ignores `settings.enabled`**:
   - `src/avatar-engine.js` never checks `settings.enabled`, and `syncUI()` in `src/extension/popup-controller.js:528-531` only toggles `.status-dot`, `aria-pressed`, and `#enabled-btn` text (`"Avatar On"` / `"Avatar Off"`). The preview canvas continues animating the shader normally even when the extension is **Off**, giving weak visual confirmation that the avatar is paused.
3. **Startup `document_start` hydration race**:
   - `bootPageBridge()` (`src/extension/page-bridge-entry.js:145`) initializes `createAvatarMediaBridge()` with `DEFAULT_AVATAR_SETTINGS` (`enabled: true` in `src/avatar-settings.js:111`) while asynchronously requesting stored settings via `SETTINGS_REQUEST`. If a call page invokes `getUserMedia()` immediately before `SETTINGS_UPDATE` arrives, it runs with `enabled: true` even if the user had saved `enabled: false`.
4. **Uninjected pre-existing tabs vs. live toggle**:
   - `extension/manifest.json:44-70` injects `page-bridge.js` and `content-script.js` at `document_start`. Tabs that were already open before installing or reloading the extension genuinely lack the bridge (`queryActiveTabStatus` reports `"Not injected on this tab — reload call tab or check site access"` at `src/extension/popup-controller.js:798`). That one-time install reload is expected, whereas toggling On/Off on an injected tab should never require a refresh.

---

## Solution Exploration & Architectural Comparison

### Option A: Persistent Switchable Track ("Live Camera Passthrough Mode" + Non-Destructive Audio Bypass)

Keep the returned `MediaStream` tracks alive in `"replace"` mode across all `ON ↔ OFF` transitions, regardless of whether the call starts `ON` or `OFF`:

- **Video (`VideoSession` + `AvatarEngine`)**:
  - `getUserMedia({ video })` in `"replace"` mode always returns a `CanvasCaptureMediaStreamTrack` backed by `AvatarEngine`, even when `settings.enabled === false`.
  - When `settings.enabled === false`:
    - `syncSharedCamera()` acquires the physical webcam (`wantsCamera = videoSessions.size > 0 && (!settings.enabled || settings.camera.enabled)`).
    - `AvatarEngine.renderFrame()` skips the avatar GLSL pass and post-compositor, and instead renders the raw camera texture directly through `programs.cameraPrep` with `u_cameraMirror = 0.0` (unmirrored, matching native webcam output to remote peers) and `u_cameraBlur = 0.0` (sharp, no privacy blur).
    - Frame pacing can use `requestVideoFrameCallback` (when supported) or normal rAF/timer to match the physical camera cadence without redundant shader GPU work.
  - When `settings.enabled === true`:
    - `AvatarEngine.renderFrame()` immediately switches back to the active shader (`voice`, `singularity`, or `custom`).
    - `syncSharedCamera()` automatically tears down the physical webcam (`teardownSharedCamera()`) if `settings.camera.enabled === false`, turning off the hardware camera LED.
- **Audio (`AvatarAudioPipeline` + lazy tap)**:
  - In `"replace"` mode, `getUserMedia({ audio })` registers an audio session without stopping the physical `inputTrack` when `enabled` flips to `false`.
  - When `enabled === false` (or `audio.mode === "passthrough"` and `!audio.reactive`), audio passes through cleanly with `AudioContext` / analysis tap either bypassed or created lazily only when `enabled && (audio.reactive || audio.mode !== "passthrough")`.
  - Note: in Chromium, swapping between a native hardware `MediaStreamTrack` and a `MediaStreamAudioDestinationNode` track mid-call cannot mutate an already-returned `MediaStream`'s track identity unless `"studio"` mode uses Web Audio from session start—or if the native `inputTrack` itself is always returned in `"passthrough"` while `"studio"` uses a persistent Web Audio graph with `bypass` mode (gain = 1, filters flat). Keeping a single non-destructively owned `inputTrack` (and routing `"studio"` / `"mute"` via a non-stopping `setBypass(true)` method) avoids dropping the call mic on `ON → OFF`.

**Trade-offs**:
- *Pros*: Works universally across Google Meet, Zoom Web, Microsoft Teams, Discord, and Safari without fragile WebRTC monkey-patching; sub-frame (`~16ms`) live switching between avatar and real camera; handles `OFF → ON`, `ON → OFF`, and `ON → OFF → ON` identically.
- *Cons*: When starting a call with `Avatar Off` in `"replace"` mode, outgoing video still flows through a `<canvas>` (`captureStream`), which can affect hardware camera resolution negotiation (if the canvas starts at `720p` while the call app asked for `1080p` or `360p`) and consumes minor GPU blit work while `Off`. Also, if the call started `ON` with `camera.enabled === false`, toggling `ON → OFF` triggers `rawGetUserMedia({ video })` asynchronously without a page user gesture, which can fail with `NotAllowedError` if the site never had camera permission.

### Option B: `RTCPeerConnection` (`RTCRtpSender.replaceTrack()`) & `MediaStream` Track Swapping

Leave `getUserMedia()` completely unwrapped when `settings.enabled === false` (or swap tracks directly on active `RTCPeerConnection` senders):

- Wrap `RTCPeerConnection.prototype.addTrack`, `addTransceiver`, and `createOffer` in `page-bridge.js`, tracking all active `RTCRtpSender` instances and swapping `sender.replaceTrack(avatarTrack)` ↔ `sender.replaceTrack(physicalCamTrack)` on toggle.

**Why Option B is fragile in production video call apps**:
- **Pre-`RTCPeerConnection` processing pipelines**: Google Meet (background blur/effects), Zoom Web (WASM media workers), and Teams route the `getUserMedia()` track through `MediaStreamTrackProcessor` / `OffscreenCanvas` / self-view `<video>` elements *before* calling `pc.addTrack()`. Replacing the track on `RTCRtpSender` bypasses or desynchronizes local self-view previews and breaks apps that expect the track returned by `getUserMedia()` to be the authoritative source.
- **Cloned tracks**: Apps routinely call `track.clone()` for lobby previews, PIP windows, and reconnects, breaking 1:1 `sender.replaceTrack()` mappings.
- **High lifecycle complexity**: Tracking peer connections, transceivers, renegotiation, and track ownership across multi-party SFU reconnects introduces hard-to-debug leaks and race conditions.

### Option C: Hybrid Architecture (Recommended)

Combine the reliability of **Option A** for `"replace"` mode with clean separation for `"virtual-device"` mode and toggle-path hardening:

| Dimension | Option A (Persistent Canvas Track) | Option B (`RTCPeerConnection.replaceTrack`) | Option C (Hybrid — Recommended) |
| --- | --- | --- | --- |
| **`"replace"` mode `OFF → ON` / `ON → OFF`** | Seamless live switch | Breaks self-view & Meet/Zoom pipelines | **Seamless live switch** via persistent `CanvasCaptureMediaStreamTrack` + non-destructive audio bypass |
| **`"virtual-device"` mode** | Would needlessly wrap default devices | Unnecessary | **Strictly non-intercepting when `Off`**; dispatches `devicechange` so call pickers update dynamically |
| **Audio `ON → OFF`** | Non-destructive bypass | Complex sender swap | **Never stops `inputTrack`**; lazy `AudioContext` + `setBypass(true)` |
| **Cross-browser compatibility (Chrome & Safari)** | High | Low–Medium | **High** |
| **Implementation complexity** | Low–Medium | High | **Low–Medium** |

---

## Detailed Implementation Blueprint

### 1. `src/avatar-engine.js` — Add `enabled === false` Camera Passthrough Mode

- In `renderFrame(now)` (`src/avatar-engine.js:498`), check `!settings.enabled`:
  - Skip audio analysis/FFT texture upload (or pack idle buffer once) and skip rendering `programs.voice`, `programs.singularity`, `programs.custom`, and `programs.composite`.
  - When `cameraVideo` is available and `uploadCameraTexture(gl, cameraTex, cameraVideo, false)` succeeds (`cameraTexHasLivePixels = true`):
    - Draw directly to the default framebuffer (`gl.bindFramebuffer(gl.FRAMEBUFFER, null)`) using `programs.cameraPrep` with `u_cameraMirror = 0.0` (unmirrored raw webcam feed) and `u_cameraBlur = 0.0` (no blur).
    - Optionally resize canvas (`setSize`) to match `cameraVideo.videoWidth × cameraVideo.videoHeight` (when `autoSizeCanvas` is `true`) so passthrough preserves the physical camera's native aspect ratio and resolution, then restore `resolveAvatarDimensions(settings.resolution)` when `settings.enabled` returns to `true`.
  - When `settings.enabled === false` and no camera frame is ready yet (or camera permission was denied), clear the framebuffer to solid dark (`gl.clearColor(0.04, 0.05, 0.07, 1.0); gl.clear(gl.COLOR_BUFFER_BIT);`) instead of continuing to render the avatar shader.
- In `setSettings(next)` (`src/avatar-engine.js:309`), when `settings.enabled` transitions from `false` to `true`, restore canvas dimensions from `settings.resolution` if `autoSizeCanvas` is enabled.

### 2. `src/avatar-media-bridge.js` — Non-Destructive Sessions & `devicechange` Notification

- **Decouple session wrapping from `settings.enabled` in `"replace"` mode**:
  - Keep `shouldInterceptVideo(constraints, settings)` / `shouldInterceptAudio(constraints, settings)` (or split interception-at-`getUserMedia` from active-avatar rendering):
    - In `"virtual-device"` mode, `enabled === false` still returns `false` (no virtual device interception when off).
    - In `"replace"` mode, `getUserMedia()` creates a switchable `VideoSession` (and `AudioSession` when `constraints.audio` is truthy) even if `settings.enabled === false`, passing `preAcquiredCamStream` directly into `createVideoSession(constraints.video, preCamStream)` when starting `Off` so the already-prompted camera stream is reused without a second `rawGetUserMedia` call.
    - When `constraints.video` is intercepted while `!settings.enabled`, start `VideoSession` in passthrough mode (physical webcam acquired immediately via `preAcquiredCamStream`, avatar shader skipped).
- **Update `syncSharedCamera()` (`src/avatar-media-bridge.js:672-676`)**:
  - Change:
    ```js
    const wantsCamera = Boolean(videoSessions.size > 0 && (!settings.enabled || settings.camera.enabled));
    ```
  - Result:
    - `Avatar On` + `camera.enabled: false` → `wantsCamera === false` → hardware webcam stays **off** (LED off).
    - `Avatar Off` → `wantsCamera === true` → hardware webcam starts/stays **on** for live passthrough.
    - `Avatar Off` → `Avatar On` (with `camera.enabled: false`) → `wantsCamera === false` → hardware webcam immediately tears down.
- **Update `updateSettings(patch)` (`src/avatar-media-bridge.js:1236-1279`)**:
  - Track `const prevEnabled = settings.enabled;`.
  - Remove the destructive `if (!settings.enabled) { session.dispose(); entry.dispose(); ... }` block.
  - Instead:
    - Forward `settings` (including `enabled`) to every `session.engine.setSettings(settings)`.
    - For `audioSessions`, call `entry.pipeline.setBypass?.(!settings.enabled)` (or `setMode(settings.enabled ? settings.audio.mode : "passthrough")`) and only sync `audioReader` to video engines when `settings.enabled`. If transitioning `OFF → ON` with `settings.audio.reactive` and `"replace"` mode while an audio session was deferred or in bypass, activate analysis non-destructively.
    - Call `await syncSharedCamera(firstSession?.originalVideoConstraint ?? true)` whenever `videoSessions.size > 0` (both when `enabled` becomes `false` and when it becomes `true`).
    - Dispatch `new Event("devicechange")` on `mediaDevices` (guarded by `typeof mediaDevices.dispatchEvent === "function"` and `typeof Event === "function"`) whenever `prevEnabled !== settings.enabled` so call apps refresh `enumerateDevices()` without reloading.
- **Expose passthrough state in `getStatus()` (`src/avatar-media-bridge.js:482-516`)**:
  - Add fields such as `videoPassthroughActive: Boolean(!settings.enabled && videoSessions.size > 0)` so the popup can report `"Avatar off — passing through real camera/mic"` accurately.

### 3. `src/avatar-audio-pipeline.js` — Non-Destructive Bypass & Lazy `AudioContext`

- Add `setBypass(bypassed)` to `createAvatarAudioPipeline`:
  - Never stop `inputTrack` on bypass (`ownsInputTracks` cleanup runs only on actual track end or bridge `uninstall()`).
  - When `bypassed === true`:
    - Return `null` from `readSamples()` so no FFT/waveform work is performed.
    - In `"studio"` mode, flatten filters/compressor and set `outGain` to `1.0` (do **not** mute the user's mic if `mode === "mute"`—toggling the extension **Off** must restore live mic audio unless the call app itself muted the track!).
    - In `"passthrough"` mode, restore `inputTrack.enabled = true` only if the extension itself disabled it for `mode === "mute"` (track an internal `mutedByExtension` boolean so an external mute by Google Meet/Zoom is never overwritten when toggling Avatar Off).
- Optionally defer `AudioContext` creation until `enabled && (reactive || mode !== "passthrough")` so calls started with `Avatar Off` incur zero Web Audio graph overhead until the user clicks **Avatar On**.

### 4. `extension/content-script.js` — Fix Duplicate `SETTINGS_UPDATE` Delivery

- In `extension/content-script.js:128-145`:
  - Update `postSettingsToPage(settings, { force = false } = {})`: skip when `!force && stamp > 0 && stamp <= latestObservedStamp` (eliminates the duplicate `storage.onChanged` echo from `storage.local` + `storage.sync` sharing the same `_updatedAt` stamp).
  - In `pushStoredSettings({ force = false } = {})`: pass `{ force: true }` when triggered by `SETTINGS_REQUEST` (`extension/content-script.js:233-237`) so late-booting `page-bridge.js` instances always receive the hydrated settings even if `content-script.js` already pushed once at `document_start`.

### 5. `src/extension/popup-controller.js` & `extension/popup.css` — Visual & Status Clarity

- In `refreshTabStatus()` (`src/extension/popup-controller.js:794-838`):
  - When `!s.enabled && (s.activeVideoSessions > 0 || s.activeAudioPipelines > 0)`, display `"Avatar off — passing through real camera/mic"` instead of `"Live in call (Voice Orb)"`.
  - Surface `s.lastCameraError` clearly if switching `ON → OFF` failed to acquire the physical webcam (e.g., site camera permission not yet granted).
- In `syncUI()` (`src/extension/popup-controller.js:528-535`):
  - Apply an `"is-paused"` visual class on the popup preview frame/badge (e.g., dimmed preview or `"PAUSED"` pill overlay in `extension/popup.html` / `extension/popup.css`) when `!settings.enabled` so the popup reflects the Off state immediately.

### 6. Rebuild Extension & Safari Artifacts

Because `extension/page-bridge.js` and `extension/lib/` are generated artifacts (`scripts/build-extension.js` and `scripts/build-safari.js`), run the build scripts after editing `src/` so Chrome and Safari bundles reflect all changes.

---

## Edge Cases, Risks & Mitigations

1. **Camera Permission Not Granted When Switching `ON → OFF` Mid-Call**:
   - *Scenario*: The user joined a call with `Avatar On` and `camera.enabled: false` on a site that has never granted physical camera access. Later, from the extension popup, they click **Avatar Off**.
   - *Risk*: `syncSharedCamera()` calls `rawGetUserMedia({ video })` inside the call tab without a fresh user gesture on that page, which can reject with `NotAllowedError`.
   - *Mitigation*: Do **not** tear down `videoSessions`; record an actionable `lastCameraError` (`"Allow camera access on this tab to switch to real webcam"`) surfaced in `#popup-status` and keep the session alive so toggling back `ON` works immediately.
2. **Passthrough Mirroring Orientation**:
   - *Risk*: `CAMERA_PREP_FRAGMENT_SHADER` mirrors horizontally when `u_cameraMirror > 0.5`. Call apps mirror local self-view in CSS while expecting an **unmirrored** stream to send to remote peers.
   - *Mitigation*: Force `u_cameraMirror = 0.0` and `u_cameraBlur = 0.0` in `AvatarEngine` whenever `!settings.enabled`.
3. **Resolution Switching Between Avatar Preset and Native Webcam**:
   - *Risk*: Resizing the `<canvas>` while `captureStream()` is active works in Chromium/WebKit, but starting a call `Off` at `720p` when the app requested `1080p` or `360p` could alter aspect ratio if not matched.
   - *Mitigation*: Match canvas size to the acquired physical camera track dimensions during passthrough (when `autoSizeCanvas` is `true`) and restore `resolveAvatarDimensions(settings.resolution)` when `settings.enabled` returns to `true`.
4. **Preserving Call-App Mute vs. Extension `Mute (Standby)`**:
   - *Risk*: If the user muted themselves inside Google Meet (`track.enabled = false`) and then toggles **Avatar Off**, blindly resetting `inputTrack.enabled = true` would unexpectedly unmute them in the meeting.
   - *Mitigation*: Track `mutedByExtension` inside `AvatarAudioPipeline`; only set `inputTrack.enabled = true` on bypass if `mutedByExtension` was `true`.
5. **Rapid `ON → OFF → ON` Clicking**:
   - *Risk*: Clicking the toggle rapidly while `acquirePhysicalCameraStream()` is still awaiting hardware initialization could leave the physical webcam running after switching back `ON`.
   - *Mitigation*: Reuse `syncSharedCamera()`'s existing `sharedCamPending` / `sharedCamDirty` re-sync loop (`src/avatar-media-bridge.js:692-856`), which already re-checks `wantsCamera` after `rawGetUserMedia` and `videoEl.play()` resolve.
6. **Existing Unit Test Expectation (`tests/avatar-media-bridge.test.js:537`)**:
   - The existing test `"updateSettings tears down active sessions when enabled becomes false"` (`tests/avatar-media-bridge.test.js:537-599`) explicitly asserts the old destructive behavior (`activeVideoSessions === 0`, `activeAudioPipelines === 0`, `engineDisposed === true`, `hwMic.stopped === true`). That test must be updated to assert live passthrough preservation in `"replace"` mode once implemented.

---

## Verification Plan

### Automated Unit Tests (to add/update when implementing)

- `tests/avatar-media-bridge.test.js`:
  - Starting a `"replace"`-mode call with `enabled: false` creates a switchable session using raw camera passthrough, and `updateSettings({ enabled: true })` switches the active engine to shader mode and releases the physical webcam when `camera.enabled === false`.
  - Starting a `"replace"`-mode call with `enabled: true`, toggling `enabled: false`, then toggling `enabled: true` preserves `videoSessions` and `audioSessions`, acquires and tears down the physical camera without stopping `hwMic`, and transitions cleanly on rapid `ON → OFF → ON`.
  - `"virtual-device"` mode does not intercept default `getUserMedia` calls when `enabled: false` and dispatches `"devicechange"` on `mediaDevices` when `enabled` changes.
- `tests/avatar-audio-pipeline.test.js`:
  - `setBypass(true)` / `setBypass(false)` preserves the hardware `inputTrack`, clears `mutedByExtension` without overriding external call-app mute (`track.enabled === false`), and resumes `readSamples()` on re-enable.
- `tests/content-script.test.js`:
  - Identical `_updatedAt` echoes across `storage.local` and `storage.sync` emit only one `SETTINGS_UPDATE` to `MAIN` world, while `SETTINGS_REQUEST` still forces initial hydration.
- `tests/popup-controller.test.js`:
  - `#popup-status` renders passthrough wording when `!s.enabled && s.activeVideoSessions > 0`, and `#enabled-btn` toggles preview paused state cleanly.

### Manual Browser Verification Checklist

1. Rebuild bundles (`build-extension.js` / `build-safari.js`) and reload the unpacked extension.
2. **Test `ON → OFF` mid-call** (Google Meet / WebRTC loopback test): join with `Avatar On` and `Enable Camera` unchecked → click `Avatar Off` → confirm video switches immediately to live unmirrored/unblurred webcam without refreshing, camera LED turns on, and mic audio remains audible to remote peer.
3. **Test `ON → OFF → ON` mid-call**: click `Avatar On` → confirm video immediately returns to the active GLSL shader and physical camera LED turns off (`camera.enabled === false`).
4. **Test `OFF → ON` mid-call**: turn `Avatar Off`, reload call tab, join call with real webcam/mic → click `Avatar On` → confirm call switches live to the shader avatar without refreshing.
5. **Test `Mute (Standby)` + `Avatar Off`**: verify toggling `Avatar Off` restores mic audio if muted by extension, while respecting a mute set inside the call app's own UI.
6. **Test `Virtual Device Only`**: toggle `Avatar On/Off` and verify the call app's device list updates via `devicechange`.
