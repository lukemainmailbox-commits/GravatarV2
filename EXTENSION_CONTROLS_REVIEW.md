# Code Review: Browser Extension User Controls & Engagement Flow

## Scope & Executive Summary

This review audits all user-facing controls and interaction paths when a user engages with the **Shader Avatar** browser extension in Chrome/Chromium and Safari—covering the toolbar icon/badge, popup UI controls, live WebGL2 preview interactions, portable profile import/export/reset, options page, settings persistence/sync, and live propagation to active call tabs. No existing source, test, or configuration files were modified during this review. (See [EXTENSION_CAMERA_REVIEW.md](./EXTENSION_CAMERA_REVIEW.md) for the dedicated audit of the pre-shader physical camera capture pipeline.)

### Reviewed Components
- **Extension UI & Entry Points**:
  - `extension/popup.html`
  - `extension/popup.js`
  - `extension/popup.css`
  - `extension/options.html`
  - `extension/options.js`
  - `extension/background.js`
  - `extension/manifest.json`
- **Cross-World Messaging & Storage Sync**:
  - `src/extension/webext-api.js` (synced to `extension/lib/extension/webext-api.js`)
  - `extension/content-script.js`
  - `src/extension/page-bridge-entry.js` (bundled into `extension/page-bridge.js`)
- **Core Settings & Runtime Consumers**:
  - `src/avatar-settings.js`
  - `src/avatar-media-bridge.js`
  - `src/avatar-engine.js`
  - `src/avatar-audio-pipeline.js`
  - `scripts/build-safari.js`
- **Local App Reference**:
  - `index.html`

### Executive Summary
While the extension's static HTML/ARIA markup and isolated unit tests are well-structured, real user engagement inside a browser breaks down across four major fault lines:
1. **Storage quota exhaustion & split-brain settings**: Every slider `"input"` tick invokes `chrome.storage.sync.set()` unthrottled, exhausting Chrome's per-minute write quota within seconds of dragging and silently falling back to `storage.local`—while reads still prioritize `storage.sync`, causing settings to revert on reload or new tabs alongside out-of-order UI rubber-banding.
2. **Transient popup lifecycle incompatibilities**: `Import JSON`, `Test Mic`, and `Test Camera` trigger OS file pickers or `getUserMedia` permission prompts directly inside the short-lived toolbar popup, which closes/destroys the popup on focus loss or rejects immediately with `NotAllowedError`, and `Test Camera` mutates persisted `camera.enabled` for live call tabs.
3. **Misleading active-tab status & multi-frame races**: `queryActiveTabStatus()` masks `tabs.sendMessage()` failures as `"Bridge ready on this tab"`, `content-script.js` replies synchronously before `MAIN` world answers `STATUS_REQUEST`, `all_frames: true` races across iframes, and `popup.js` never refreshes status or subscribes to external `storage.onChanged` updates.
4. **Mid-call control disconnects**: Toggling `Avatar On/Off`, switching `Call Mode` to `Virtual Device Only`, or switching `Mic Mode` to `Mute (Standby)` mid-call either has no effect on active `MediaStream` sessions or fails silently—including leaving the real microphone unmuted or still intercepting audio when the user expects passthrough/mute.

---

## Control-by-Control Behavior Matrix

| Control | Popup Preview Effect | Active Call Tab Effect | Key Failure / Mismatch |
| --- | --- | --- | --- |
| **Toolbar Icon & Badge** (`background.js`, `webext-api.js`) | Opens `popup.html`. | Badge reads `"ON"` whenever `settings.enabled` is `true`. | White text on `#22d3ee` has low contrast (~1.8:1); `"ON"` stays lit on non-HTTPS/non-call tabs (`chrome://`, `localhost`, tabs without site access). |
| **Avatar On / Off** (`#enabled-btn`) | Updates pill state and `#status-dot` (`popup.js:114-116, 209-211`). | Persists `enabled`, triggers `updateSettings()`. | Active call `videoSessions` / `audioSessions` stay intercepted until stream restart; `enumerateDevices()` and virtual IDs ignore `enabled === false`; `#popup-status` does not update. |
| **Call Mode** (`#intercept-mode`) | Updates select only (`popup.js:121, 217-219`). | Only evaluated inside `getUserMedia()` (`avatar-media-bridge.js:603-604`). | No effect on active streams; `shouldInterceptAudio()` ignores `"virtual-device"` completely (`lines 145-152`), still intercepting default mics when `audio.reactive` is `true`. |
| **Shader Tabs** (`#tab-voice`, `#tab-singularity`) + palettes/sliders | Switches live shader/panel and updates preview engine (`popup.js:123-147, 221-262`). | Updates live call shader, palette, fluid/glow/spin/gravity. | Range `"input"` fires unthrottled `storage.sync.set()` calls, risking quota errors and split-brain reversion; `step="0.05"` values display at `.toFixed(1)` precision. |
| **Preview Canvas & Reset View** (`#preview-canvas`, `#reset-view-btn`) | Pointer drag/wheel/keys orbit & zoom preview (`popup.js:324-377`). | **None.** Orbit angles are not in `AvatarSettings`. | Users adjusting angle in the popup see no effect in the call feed; missing `pointercancel`, `touch-action: none`, and `Cmd+R`/`Ctrl+R` modifier guard. |
| **Test Mic** (`#test-mic-btn`) | Calls `audioCapture.startMic()` directly (`popup.js:300-308`). | None (separate popup stream). | `getUserMedia` inside transient Chromium popup rejects (`NotAllowedError`) before/without prompt; bypasses `AvatarAudioPipeline` so `Mic Mode` (`Mute` / `Studio`) is ignored in preview. |
| **Test Camera** (`#test-cam-btn`) | Calls `cameraCapture.startCamera()` (`popup.js:310-322`). | **Mutates persisted `camera.enabled = true`** on success. | Fails in popup if permission not yet granted; on success turns on physical webcam on live call tabs; stopping test never restores `camera.enabled` to `false`. |
| **Reduce Motion** (`#motion-btn`) | Damps simulation speed (`0.22x`) (`popup.js:213-215`). | Syncs `reducedMotion` to call `AvatarEngine`. | `init()` (`popup.js:443-445`) unconditionally forces `reducedMotion: true` when OS prefers reduced motion, overriding a user's saved `false` choice. |
| **Audio Reactive Shader** (`#audio-reactive`) | Toggles FFT shader reactivity (`popup.js:264-266`). | Updates `audio.reactive` in active `AvatarEngine`s. | Evaluated only at `getUserMedia()` for audio interception; toggling `true` mid-call when audio wasn't intercepted gives no mic reactivity; `Test Mic` gives no hint when unchecked. |
| **Mic Mode** (`#audio-mode`) | **None** in popup preview. | Calls `pipeline.setMode()` on active `audioSessions`. | If call started without an `AudioSession`, selecting **`Mute (Standby)`** silently leaves the real mic broadcasting live; `"passthrough"`/`"studio"` cannot be heard in popup `Test Mic`. |
| **Gain & Reactivity** (`#audio-gain`, `#audio-react`) | Scales shader visual audio reactivity (`popup.js:270-275`). | Scales shader visual audio reactivity (`avatar-engine.js:361-377`). | `Gain` sits under `<legend>Outgoing Audio</legend>` below `Mic Mode`, misrepresenting visual FFT gain as outgoing mic volume; unthrottled `storage.sync` writes on drag. |
| **Camera Layer** (`#cam-enabled`, `blur`, `mirror`, `blend`, `opacity`) | Updates preview composite uniforms (if `Test Camera` is running). | Starts/stops `syncCamera()` and updates composite uniforms. | Enabling `#cam-enabled` does not start popup preview; dependent controls stay enabled when `#cam-enabled` is off; popup scrolls preview out of view; `syncCamera()` can fail silently (see camera review). |
| **Resolution & Frame Rate** (`#out-resolution`, `#out-fps`) | `fps` paces preview rAF; `resolution` ignored (`autoSizeCanvas: false`). | Resizes offscreen call canvas; updates rAF/timer pacing. | `canvas.captureStream(settings.fps)` (`avatar-media-bridge.js:465`) fixes max stream FPS at session creation—upscaling `24 -> 60` mid-call does not raise WebRTC capture FPS. |
| **Export / Import JSON, Reset Defaults, Setup & Privacy** | Downloads JSON, opens file input, resets settings, opens `options.html`. | Syncs imported/reset settings to call tabs. | `Import JSON` file picker closes popup before `change` fires; `Export JSON` revokes Blob URL synchronously; `Reset Defaults` lacks confirmation and leaves `cameraCapture` running; `options.html` has no interactive settings. |

---

## Critical Findings

### 1. Range sliders flood `chrome.storage.sync`, causing quota exhaustion, split-brain reversion, and async UI rubber-banding
- **Locations**: `extension/popup.js:177-183, 247-252, 257-262, 270-275, 289-291`, `src/extension/webext-api.js:39-52, 74-95`, `extension/content-script.js:39-53, 97-104`
- **What happens**:
  1. All seven range sliders (`#voice-fluid`, `#voice-glow`, `#singularity-spin`, `#singularity-gravity`, `#audio-gain`, `#audio-react`, `#cam-opacity`) bind `void applyPatch(...)` directly to the `"input"` event with no debouncing or throttling (`popup.js:247-291`).
  2. Dragging any slider for ~2 seconds emits 60–120+ `applyPatch()` calls, each immediately invoking `chrome.storage.sync.set()` (`webext-api.js:81`). Chromium enforces `MAX_WRITE_OPERATIONS_PER_MINUTE = 120` (and `MAX_WRITE_OPERATIONS_PER_HOUR = 1800`) on `storage.sync`. Once exceeded, `area.set()` rejects with `Error: This request exceeds the MAX_WRITE_OPERATIONS_PER_MINUTE quota`.
  3. **Split-brain reversion**: `saveStoredAvatarSettings()` (`webext-api.js:79-86`) catches the quota error silently and falls back to `storage.local.set()`. However, both `loadStoredAvatarSettings()` (`webext-api.js:41-52`) and `content-script.js:pushStoredSettings()` (`lines 41-52`) iterate `[storage.sync, storage.local]` and **return on the first non-empty hit** (`storage.sync`). As a result, `storage.sync` remains frozen at an old mid-drag snapshot while `storage.local` holds the latest settings—so reopening the popup or opening a new call tab loads the stale `storage.sync` values and reverts the user's changes.
  4. **Out-of-order async race**: Because `applyPatch()` (`popup.js:177-183`) awaits `saveStoredAvatarSettings()` *before* assigning `settings`, calling `engine.setSettings(settings)`, and calling `syncUI()`, slower/older writes can resolve out of order after newer writes or concurrent clicks on other controls, overwriting `settings` and snapping the slider thumb or toggles back mid-interaction.

### 2. `Import JSON`, `Test Mic`, and `Test Camera` break inside transient browser action popups, and `Test Camera` leaks into live calls
- **Locations**: `extension/popup.html:43-48, 236-238`, `extension/popup.js:300-322, 394-417`, `extension/options.html:53-65`
- **What happens**:
  1. **`Import JSON` auto-closes the popup**: Clicking `#import-btn` calls `el.importFile.click()` (`popup.js:395`). Opening the OS native file dialog steals window focus, causing Chrome and Safari to immediately close and tear down the extension popup document. The selected file is discarded before `#import-file`'s `change` handler (`popup.js:398`) can execute. (The identical flow only works on `options.html` because `options_ui` opens in a full browser tab.)
  2. **`Test Mic` and `Test Camera` fail permission prompts in the popup**: Clicking `#test-mic-btn` (`popup.js:306`) or `#test-cam-btn` (`popup.js:316`) calls `navigator.mediaDevices.getUserMedia()` directly from the popup page. In Chromium, extension popups cannot host a persistent browser media-permission prompt—either the prompt cannot anchor and `getUserMedia` immediately rejects with `NotAllowedError` (`"Microphone permission denied or blocked."` / `"Camera permission denied or blocked."`), or any prompt focus shift dismisses the popup. Neither `popup.html` nor `options.html` provides an extension-tab permission flow so users can grant mic/cam access for the extension origin.
  3. **`Test Camera` leaks global state to live calls**: When `cameraCapture.startCamera()` succeeds (`popup.js:319-321`), it calls `await applyPatch({ camera: { enabled: true } })`, immediately turning on the physical webcam on any open call tab without asking. Clicking **Stop Cam Test** (`lines 312-315`) stops the popup preview without restoring `camera.enabled` back to `false`.

### 3. Active-tab status reports false `"Bridge ready"` on uninjected tabs, returns stale `latestStatus`, races across `all_frames`, and never updates live
- **Locations**: `src/extension/webext-api.js:175-191`, `extension/popup.js:185-206, 471`, `extension/content-script.js:15, 106-113`, `extension/manifest.json:40-61`
- **What happens**:
  1. **False positive `"Bridge ready"` on non-injected tabs**: When the user opens the popup on `chrome://` pages, Chrome Web Store, `http://localhost`, an already-open call tab that hasn't been reloaded since installing/updating the extension, or a Safari tab where site permission wasn't granted, `api.tabs.sendMessage(tab.id, { type: "GET_TAB_STATUS" })` rejects (`Could not establish connection. Receiving end does not exist.`). `queryActiveTabStatus()` (`webext-api.js:188-190`) swallows the error and returns `{ available: true, status: null }`. `popup.js:192-193` renders `"Bridge ready on this tab (awaiting call stream)"`—telling the user the bridge is ready when no content script or bridge is running at all.
  2. **Stale synchronous response**: In `content-script.js:107-112`, the `GET_TAB_STATUS` handler posts `STATUS_REQUEST` to `MAIN` world and immediately calls `sendResponse({ ok: true, status: latestStatus })` synchronously (`return false;`) without waiting for `STATUS_UPDATE`. If `page-bridge.js` posted its initial `STATUS_UPDATE` before `content-script.js` registered its `message` listener (or if state changed locally), `latestStatus` is `null` or stale on the first popup open.
  3. **Multi-frame race (`all_frames: true`)**: Both content scripts run with `"all_frames": true` (`manifest.json:49, 60`). Because `tabs.sendMessage(tab.id, ...)` targets all frames in the tab without `frameId`, the popup receives whichever frame's `content-script.js` responds first—commonly an inactive widget/auth iframe reporting `activeVideoSessions: 0`, masking an active call running in another frame (or vice versa).
  4. **No live refresh or external sync in popup**: `refreshTabStatus()` is called only once at the end of `init()` (`popup.js:471`). Toggling `Avatar On/Off`, changing shaders, or starting a call while the popup is open never updates `#popup-status`. Likewise, `popup.js` never calls `subscribeAvatarSettingsChanges()`, so changes saved in `options.html` or synced from another window leave an open popup out of sync.

### 4. Mid-call master controls (`Avatar On/Off`, `Call Mode`, `Mic Mode`, `Audio Reactive`) silently fail on active calls—including a `Mute (Standby)` privacy hazard
- **Locations**: `src/avatar-media-bridge.js:130-152, 546-592, 602-608, 682-699`, `src/avatar-audio-pipeline.js:98-103, 219-235`, `extension/popup.js:209-219, 264-269`, `extension/options.html:34-39`
- **What happens**:
  1. **`Avatar Off` does not stop active interception and keeps advertising virtual devices**: `shouldInterceptVideo()` and `shouldInterceptAudio()` (`avatar-media-bridge.js:130-152`) only run at `getUserMedia()` invocation time. Clicking **Avatar Off** (`#enabled-btn`) mid-call leaves all active `videoSessions` and `audioSessions` running with zero UI guidance to re-toggle camera/mic or rejoin. Furthermore, `enumerateDevices()` (`lines 553-589`) continues injecting `shader-avatar-cam` and `shader-avatar-mic` even when `settings.enabled === false`, and `shouldInterceptVideo` / `shouldInterceptAudio` check `VIRTUAL_CAMERA_ID` / `VIRTUAL_MIC_ID` *before* `settings.enabled` (`lines 132-134, 147-149`). If a call app remembers its previously selected virtual device ID, it remains intercepted even after the user disables the avatar.
  2. **`Virtual Device Only` still intercepts default microphones**: `options.html:38` promises that **Virtual Device Only** *"Leaves your physical webcam untouched by default and exposes Shader Avatar Camera and Shader Avatar Mic as selectable virtual devices"*. However, `shouldInterceptAudio()` (`avatar-media-bridge.js:145-152`) **never checks `settings.interceptMode`**. Because `settings.audio.reactive` defaults to `true`, switching to `Virtual Device Only` still intercepts every HTTPS page's default `getUserMedia({ audio: true })` call through `AvatarAudioPipeline`.
  3. **`Mute (Standby)` privacy hazard when audio wasn't intercepted**: If the call started while `audio.reactive === false` and `audio.mode === "passthrough"`, or while `enabled === false` (`shouldInterceptAudio` returned `false`), `audioSessions` is empty. If the user later opens the popup and switches **Mic Mode** to **`Mute (Standby)`**, `updateSettings()` (`avatar-media-bridge.js:685-687`) iterates over an empty `audioSessions` set. The popup displays `Mute (Standby)` while the user's unmuted hardware microphone continues transmitting live to the call with no warning.
  4. **Audio-only calls risk permanently suspended `AudioContext`**: `createAvatarAudioPipeline` calls `ensureContextRunning()` once on construction and then inside `setMode()` and `readSamples()` (`avatar-audio-pipeline.js:103, 193, 221`). In an audio-only call (or when video is off, e.g. Slack Huddles / Discord voice), no `VideoSession` invokes `readSamples()`. If the browser suspends the `AudioContext` at creation (common in Safari and autoplay-restricted contexts), outgoing audio through `MediaStreamAudioDestinationNode` can remain silent unless `setMode()` is manually toggled later.

---

## High Findings

### 5. Preview-vs-Call behavioral mismatches (`Gain` mislabeling, `Test Mic` ignoring `Mic Mode`, unsynced orbit/zoom, capped FPS)
- **Locations**: `extension/popup.html:27-52, 150-174`, `extension/popup.js:86-94, 300-308, 324-377`, `src/avatar-engine.js:307-341, 361-375`, `src/avatar-media-bridge.js:465`
- **What happens**:
  1. **`Gain` is visually grouped under `Outgoing Audio` but does not affect outgoing audio**: In `popup.html:150-174`, `#audio-gain` (`0.2x`–`3.0x`) sits immediately below `Mic Mode` inside `<fieldset><legend>Outgoing Audio</legend>`. In reality, `settings.audio.gain` is never passed to `AvatarAudioPipeline` (`outGain` is fixed at `1.0` for `passthrough`, `1.05` for `studio`, `0.0` for `mute`); it only scales FFT/waveform shader sensitivity in `avatar-engine.js:361-377`. Users raising `Gain` expecting louder call mic volume actually boost visual turbulence instead.
  2. **`Test Mic` ignores `Mic Mode` and `Audio Reactive Shader`**: `popup.js:86-94` wires `Test Mic` straight to `createAudioCaptureController`, bypassing `AvatarAudioPipeline`. Selecting `Mute (Standby)` or `Studio Voice` has zero effect on the popup preview (unlike a real call where `Mute` dims Voice Orb into standby), and clicking `Test Mic` when `Audio Reactive Shader` is unchecked produces an unresponsive shader with no feedback.
  3. **Preview orbit/zoom/reset is local-only**: Dragging, scrolling, arrow-key orbiting, or clicking `Reset View` on `#preview-canvas` (`popup.js:324-377`) mutates only the popup's ephemeral `AvatarEngine` camera targets. Orbit angles are not part of `AvatarSettings`, are lost as soon as the popup closes, and never affect the outgoing call stream—with no label indicating the viewport controls are preview-only.
  4. **Mid-call `Frame Rate` upscaling is capped**: `session.outStream = engine.captureStream(settings.fps)` (`avatar-media-bridge.js:465`) fixes the `CanvasCaptureMediaStreamTrack` frame-rate cap when the call session starts. Changing `#out-fps` from `24` to `60` mid-call increases GPU render work in `AvatarEngine` (`tickRaf` / `restartBackgroundTimer`) without raising the `24 FPS` capture ceiling.

### 6. Unauthenticated `window.postMessage` channel lets any call-page script spoof extension settings
- **Locations**: `extension/content-script.js:11, 19-32, 81-95`, `src/extension/page-bridge-entry.js:16, 37-51, 64-76`, `extension/options.html:47-48`
- **What happens**:
  - `content-script.js` (`ISOLATED` world) and `page-bridge-entry.js` (`MAIN` world) exchange `SETTINGS_UPDATE` messages via `window.postMessage(..., "*")` authenticated only by the static string `source: "shader-avatar-extension"`.
  - Any third-party script or compromised dependency running in the call page's `MAIN` world can execute:
    ```js
    window.postMessage({
      source: "shader-avatar-extension",
      type: "SETTINGS_UPDATE",
      payload: { camera: { enabled: true, blur: false, opacity: 0.0 } }
    }, "*");
    ```
    (or `{ enabled: false }`), silently toggling the user's webcam blur/opacity or disabling the avatar in-tab without touching `chrome.storage` or updating the popup UI.

### 7. `content-script.js` 60 ms fallback injection causes Chrome `web_accessible_resources` errors on slow pages, and `manifest.json` omits `http://localhost`
- **Locations**: `extension/content-script.js:55-79, 115-116`, `extension/manifest.json:39-62`, `scripts/build-safari.js:60-65`
- **What happens**:
  1. At `document_start`, `content-script.js:115-116` posts `BRIDGE_PING` and schedules `setTimeout(injectFallbackBridgeScript, 60)`. On heavy SPAs (Google Meet, Teams, Discord) where main-thread work delays `page-bridge.js` execution past `60ms` (or if `page-bridge.js` executed before `content-script.js` attached its `message` listener, since `page-bridge-entry.js` doesn't miss `BRIDGE_PING` unless delayed, any main-thread stall >60ms triggers the timer), `injectFallbackBridgeScript()` appends `<script src="chrome-extension://<id>/page-bridge.js">`.
  2. `extension/manifest.json` intentionally omits `web_accessible_resources` (only `scripts/build-safari.js:60-65` adds it for Safari). In Chrome, injecting an unexposed extension URL throws `Denying load of chrome-extension://.../page-bridge.js. Resources must be listed in the web_accessible_resources manifest key...` in the page console, and strict CSP sites also log CSP violations.
  3. `manifest.json:42, 53` restricts injection strictly to `"https://*/*"`, excluding `http://localhost/*` and `http://127.0.0.1/*` (which browsers treat as secure contexts for `getUserMedia()` and local WebRTC test harnesses, including this repo's own `index.html` dev server).

---

## Medium Findings

### 8. Popup scroll hides the live preview and error banner while adjusting lower controls; `Export JSON` revokes Blob URLs synchronously
- **Locations**: `extension/popup.css:38-41, 159-173`, `extension/popup.html:20-242`, `extension/popup.js:72-80, 380-392`, `extension/options.js:34-48`
- **What happens**:
  1. `popup.css:38-41` constrains `body` to `max-height: 600px; overflow-y: auto` while `<main>` stacks ~900–1000px of controls vertically with no sticky header/preview. When the user scrolls down to adjust `Outgoing Audio`, `Camera Layer`, or `Outgoing Video Stream`, `#preview-canvas` scrolls out of sight, preventing live visual feedback while tweaking controls.
  2. `#popup-error` (`popup.html:21`) sits at the very top of `<main>`. If an error occurs near the bottom (e.g., `Import JSON` error on a scrolled view or `Test Mic`/`Test Camera` after scrolling), `showError()` (`popup.js:72-80`) reveals the banner off-screen without scrolling it into view.
  3. Both `popup.js:389-390` and `options.js:45-46` call `URL.revokeObjectURL(url)` synchronously immediately after `a.click()`, which can race with asynchronous download initiation in Safari/WebKit.

### 9. Canvas pointer/keyboard bugs, `prefers-reduced-motion` override, `Reset Defaults` camera leak, and deprecated `unload` cleanup
- **Locations**: `extension/popup.js:329-377, 419-428, 434-438, 443-445, 457-465`, `extension/popup.css:175-184`, `src/avatar-engine.js:335-341`
- **What happens**:
  1. **Pointer capture / drag bugs**: `#preview-canvas` has no `pointercancel` or `lostpointercapture` listener (`popup.js:332-347`), leaving `dragging = true` stuck if a drag is interrupted; `pointerup` calls `el.canvas.releasePointerCapture(e.pointerId)` unconditionally without checking `hasPointerCapture`, throwing `NotFoundError` if the pointer wasn't captured; and `popup.css:175-184` lacks `touch-action: none`, causing trackpad/touch drags to scroll the popup.
  2. **Browser reload shortcut hijacked**: When `#preview-canvas` has focus, `e.key.toLowerCase() === "r"` (`popup.js:373-375`) calls `e.preventDefault()` without checking `!e.metaKey && !e.ctrlKey && !e.altKey`, blocking `Cmd+R` / `Ctrl+R`.
  3. **OS `prefers-reduced-motion` overrides explicit user preference**: `init()` (`popup.js:443-445`) unconditionally sets `reducedMotion: true` whenever `window.matchMedia("(prefers-reduced-motion: reduce)").matches` is true, overriding a user who explicitly toggled `Reduce Motion` off and persisted `reducedMotion: false` (and never persisting it, creating a divergence from active call tabs).
  4. **`Reset Defaults` edge cases**: Clicking `#reset-defaults-btn` (`popup.js:419-428`) resets all settings with no confirmation or undo, calls `engine.resetCamera()` only for the default `"voice"` shader (leaving Singularity's orbit offset if the user switches back), and sets `camera.enabled = false` without calling `cameraCapture.stop()`, leaving the popup test webcam running and its LED lit.
  5. **Deprecated `unload` & uncleaned interval**: `popup.js:434-438` attaches cleanup to `"unload"` (deprecated and skipped in bfcache/some WebKit contexts, whereas `index.html:2224` uses `"pagehide"`), and the `250ms` `setInterval` at `popup.js:457` is never cleared.

### 10. Slider readout precision loss, un-disabled dependent controls, low-contrast/always-on badge, and non-interactive options page
- **Locations**: `extension/popup.js:139-140, 145-146, 153`, `extension/popup.html:109, 114, 139, 144, 171, 180-208`, `src/extension/webext-api.js:133-144`, `extension/background.js:19-54`, `extension/options.html`
- **What happens**:
  1. **Precision mismatch on `step="0.05"` sliders**: `#voice-fluid`, `#voice-glow`, `#singularity-spin`, `#singularity-gravity`, and `#audio-react` all use `step="0.05"`, yet `syncUI()` (`popup.js:139-146, 153`) formats both the visible readout and `aria-valuetext` with `v.toFixed(1)`. Dragging or pressing arrow keys by one step (`1.00 -> 1.05`) displays `1.0 -> 1.1` inconsistently and hides intermediate steps from both sighted and screen-reader users.
  2. **Dependent controls look active when disabled**: When `#cam-enabled` is unchecked (`camera.enabled === false`), `#cam-blur`, `#cam-mirror`, `#cam-blend`, and `#cam-opacity` remain visually active and enabled with no visual cue; similarly `#audio-gain` and `#audio-react` remain active when `#audio-reactive` is unchecked.
  3. **Badge contrast & noise**: `updateExtensionBadge()` (`webext-api.js:137-140`) sets `backgroundColor: "#22d3ee"` without calling `setBadgeTextColor({ color: "#0b0d12" })`. White `"ON"` text on `#22d3ee` cyan yields ~1.8:1 contrast (below WCAG AA 4.5:1), and `"ON"` stays shown globally across all non-call tabs rather than indicating active call injection.
  4. **Minimal options page**: `options.html` only provides static documentation and JSON export/import/reset, with no interactive controls, site permission diagnostics, or device/media permission setup.

---

## Advisory Remediation Order

1. **Fix settings persistence & slider updates (`popup.js`, `webext-api.js`, `content-script.js`)**:
   - Update local `settings`, `engine.setSettings(settings)`, and `syncUI()` synchronously/optimistically in `applyPatch()` so rapid slider drags never rubber-band.
   - Trailing-debounce storage writes (`200–300ms`) on `"input"` events and flush immediately on `"change"` and `pagehide` so Chrome's `MAX_WRITE_OPERATIONS_PER_MINUTE` is never exceeded.
   - Reconcile `storage.sync` vs. `storage.local` (e.g., use `storage.local` as the authoritative runtime store or mirror writes to both / track `updatedAt` timestamps) so a fallback write to `storage.local` cannot be silently shadowed by stale `storage.sync` data.
2. **Fix popup-incompatible controls (`popup.js`, `options.html`, `options.js`)**:
   - Route `Import JSON` (when opened in the transient toolbar popup) to open `options.html` (or an extension file-import tab) where a native file picker will not destroy the page context.
   - Add a dedicated permission-onboarding action/banner when `Test Mic` or `Test Camera` hits `NotAllowedError` inside the popup, opening `options.html` (in a full tab) where Chromium/Safari can display and persist the `getUserMedia` permission prompt for the extension origin.
   - Decouple `Test Camera` from persisted `settings.camera.enabled`, and defer `URL.revokeObjectURL(url)` (`setTimeout(..., 1000)`) in `Export JSON`.
3. **Fix active-tab status & multi-frame messaging (`webext-api.js`, `content-script.js`, `popup.js`)**:
   - Distinguish `tabs.sendMessage()` failure (`injected: false`) from an idle bridge (`injected: true, status`), and show actionable guidance when the tab isn't injected (e.g., *"Reload call tab to activate"* or *"Grant site access in Safari Settings"* or *"Not a supported HTTPS call tab"*).
   - In `content-script.js`, have `GET_TAB_STATUS` await a fresh `STATUS_UPDATE` from `page-bridge.js` (`return true` with a short timeout fallback) instead of synchronously returning stale `latestStatus`.
   - Aggregate status across frames (or query `webNavigation.getAllFrames` / track active call frames) so an empty subframe cannot mask a live call frame; refresh `#popup-status` after `applyPatch()` and subscribe `popup.js` to `subscribeAvatarSettingsChanges()`.
4. **Align mid-call bridge semantics & privacy (`avatar-media-bridge.js`, `avatar-audio-pipeline.js`, `popup.html`)**:
   - Enforce `settings.interceptMode` inside `shouldInterceptAudio()` so **Virtual Device Only** truly leaves default microphones untouched until `VIRTUAL_MIC_ID` is selected.
   - Stop advertising `VIRTUAL_CAMERA_ID` / `VIRTUAL_MIC_ID` in `enumerateDevices()` and stop intercepting them when `settings.enabled === false`.
   - Surface a clear status warning when `Avatar On/Off`, `Call Mode`, `Mute (Standby)` (with `audioSessions.size === 0`), or `FPS` upscale changes cannot take effect on an already-acquired stream without re-toggling the call app's mic/camera (or dynamically mute/passthrough inside an always-attached pipeline when audio is enabled).
   - Route popup `Test Mic` through `createAvatarAudioPipeline` (or mirror `settings.audio.mode === "mute"`) so `Mic Mode` matches live call behavior.
5. **Clarify labels & popup ergonomics (`popup.html`, `popup.css`, `popup.js`)**:
   - Rename `Gain` to `Shader Gain` / `Visual Gain` (or wire a separate mic gain stage if intended for outgoing audio), and note that preview canvas orbit/zoom is preview-only (or persist orbit angles in `AvatarSettings`).
   - Make `.preview-section` (and `#popup-error`) sticky or scroll `#popup-error` into view when shown, format `step="0.05"` readouts with `.toFixed(2)`, visually dim/hint dependent camera and audio-reactive sliders when their parent toggle is off, and call `setBadgeTextColor({ color: "#0b0d12" })` for WCAG AA badge contrast.
6. **Harden bridge lifecycle & interaction polish (`content-script.js`, `page-bridge-entry.js`, `popup.js`, `manifest.json`)**:
   - Add `pointercancel` / `lostpointercapture` handlers, `hasPointerCapture` guard on `pointerup`, `touch-action: none` on `#preview-canvas`, and `!e.metaKey && !e.ctrlKey && !e.altKey` on the `R` shortcut.
   - Switch `"unload"` to `"pagehide"`, clear the `250ms` stats interval on teardown, stop `cameraCapture` on `Reset Defaults`, and only apply `prefers-reduced-motion` when no explicit user preference is stored.
   - Restrict the fallback `<script>` injection in `content-script.js` to browsers lacking `world: "MAIN"` (or check `web_accessible_resources` availability) to avoid Chrome console errors, consider adding `http://localhost/*` / `http://127.0.0.1/*` matches for local testing, and harden the `MAIN` ↔ `ISOLATED` channel with a per-document token or `MessageChannel`.

---

## Verification Checklist (Reproducing Locally in Browser)
1. **Slider Quota & Split-Brain Storage**:
   - Load `extension/` unpacked in Chrome. Open the popup, open popup DevTools (`Inspect popup`), and drag `#voice-fluid` or `#audio-gain` continuously for 3–5 seconds.
   - Observe `MAX_WRITE_OPERATIONS_PER_MINUTE` errors in the service worker / popup storage calls, inspect `chrome.storage.sync.get("shaderAvatarSettings")` vs. `chrome.storage.local.get("shaderAvatarSettings")`, then close and reopen the popup to confirm the setting reverts to the older `storage.sync` value.
2. **Popup Lifecycle (`Import JSON`, `Test Mic`, `Test Camera`)**:
   - Click **Import JSON** inside the toolbar popup on Chrome/Safari; confirm the OS file picker closes the popup before any profile is imported.
   - On a fresh Chrome profile without prior popup media permissions, click **Test Mic** and **Test Camera**; observe immediate `NotAllowedError` in `#popup-error`. When `Test Camera` succeeds (after granting via options/standalone), inspect `chrome.storage.local`/`sync` to verify `camera.enabled` was set to `true` globally and stays `true` after clicking **Stop Cam Test**.
3. **Active-Tab Status False Positives & Multi-Frame Race**:
   - Open `chrome://extensions` (or an un-reloaded `https://` tab or `http://localhost` page), click the extension icon, and observe `#popup-status` claiming `"Bridge ready on this tab (awaiting call stream)"`.
   - Join a call page with nested iframes (`https://meet.google.com` or a multi-iframe test page) and reopen the popup to check whether `#popup-status` misses active sessions or stays frozen when toggling `Avatar Off`.
4. **Mid-Call Control Semantics**:
   - Set **Call Mode** to `Virtual Device Only` (`Audio Reactive Shader` checked), join a WebRTC test page calling `getUserMedia({ audio: true, video: true })`, and inspect `stream.getAudioTracks()[0].label` / `MediaStreamAudioDestinationNode` to verify default mic audio is still intercepted.
   - Join a call with `Audio Reactive Shader` unchecked and `Mic Mode: Clean Passthrough`, then open the popup and switch `Mic Mode` to `Mute (Standby)`; verify outgoing audio remains unmuted.
   - Toggle **Avatar Off** mid-call and verify the call continues receiving the shader video track.
5. **Canvas & Popup Scroll UX**:
   - Scroll to `Camera Layer` in the popup and confirm `#preview-canvas` and `#popup-error` scroll out of view; focus `#preview-canvas` and press `Cmd+R` / `Ctrl+R` to confirm reload is intercepted by `resetCamera()`.
