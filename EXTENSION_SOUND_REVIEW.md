# Code Review: Browser Extension Sound Sampling Pipeline (Pre-Shader)

## Scope & Executive Summary

This review audits **only** the code responsible for capturing microphone/audio input, routing it through Web Audio analysis (`AudioContext` + `AnalyserNode`), computing per-frame band/onset features, and uploading the `512×2` `R8` FFT/waveform texture and audio uniforms up to (but not including) shader rendering in the browser extension, contrasted with the working local web app. No source files were modified during this review.

### Reviewed Components
- **Local App (Reference Implementation)**:
  - `index.html` (`createAudioCaptureController`, `#mic-btn`, `#tab-audio-btn`, `#audio-device`, `drawAudioMeter`, `audioCapture.readSamples()`, `analyzer.update()`, `packAudioTextureData`, `uploadAudioTexture`, `computeFrameAudioUniforms`)
  - `src/audio-capture.js`
  - `src/audio-analysis.js`
  - `src/audio-gpu.js`
- **Extension Call-Tab Bridge (`MAIN` & `ISOLATED` worlds)**:
  - `src/avatar-media-bridge.js` (bundled into `extension/page-bridge.js` via `scripts/build-extension.js`)
  - `src/avatar-audio-pipeline.js`
  - `src/avatar-engine.js`
  - `src/avatar-settings.js`
  - `src/extension/page-bridge-entry.js`
  - `extension/content-script.js`
  - `extension/manifest.json`
- **Extension Popup Preview & Options**:
  - `extension/popup.js`
  - `extension/popup.html`
  - `extension/options.html` / `extension/options.js`
  - `extension/lib/audio-capture.js`, `extension/lib/audio-analysis.js`, `extension/lib/audio-gpu.js` (exact copies of `src/`)

### Why the Local App Works While the Extension Fails or Degrades
The local app captures microphone or tab/system audio using `createAudioCaptureController` (`src/audio-capture.js`) directly inside a user click gesture, requests raw uncolored audio (`echoCancellation: false, noiseSuppression: false, autoGainControl: false`), `await`s `ctx.resume()` before marking capture active, attaches an `"ended"` listener to the hardware track, lets the user pick an explicit input device (`#audio-device`), and provides immediate visual feedback via `#audio-meter` and `#audio-status`.

By contrast, `scripts/build-extension.js` (`PAGE_BRIDGE_GRAPH`) bundles all 412 lines of `src/audio-capture.js` into `extension/page-bridge.js` **solely** for the 4-field `ANALYSER_CONFIG` constant (`src/avatar-audio-pipeline.js:10`), while re-implementing audio capture and Web Audio graph wiring across `src/avatar-media-bridge.js` and `src/avatar-audio-pipeline.js`. That bridge introduces critical defects in `AudioContext` autoplay/interruption handling, `shouldInterceptAudio` mode logic, incomplete virtual-device constraint sanitization, broken WebRTC acoustic echo cancellation (AEC), multi-session/cloned-track lifecycle bugs, call-app mute blindness, and extension-popup permission dismissal.

---

## Side-by-Side Comparison

| Aspect | Local App (`index.html` + `src/audio-capture.js`) | Extension Call-Tab Bridge (`src/avatar-media-bridge.js` + `src/avatar-audio-pipeline.js`) | Extension Popup Preview (`extension/popup.js` + `src/audio-capture.js`) |
| --- | --- | --- | --- |
| **Audio acquisition & constraints** | Direct click -> `{ echoCancellation: false, noiseSuppression: false, autoGainControl: false }` + optional `{ exact: deviceId }` (`src/audio-capture.js:294-305`). Also supports `getDisplayMedia` tab/system audio. | Intercepts call app's `getUserMedia({ audio })`, forwards call-app constraints (typically AEC/NS/AGC enabled) after partial `stripVirtualDeviceId` (`src/avatar-media-bridge.js:491-496`). | Calls `audioCapture.startMic()` with raw constraints directly inside popup (`extension/popup.js:300-308`). |
| **`AudioContext` activation & recovery** | `await ctx.resume()` inside user click (`src/audio-capture.js:240-243`). | Fire-and-forget `ensureContextRunning()` on creation and every frame; swallows errors, ignores `"interrupted"` state, registers no gesture unlock (`src/avatar-audio-pipeline.js:96-103, 221`). | `await ctx.resume()` inside popup click; popup closes on first-time permission prompt (`extension/popup.js:306, 434`). |
| **Web Audio graph & `AnalyserNode`** | `source -> analyser` (`smoothingTimeConstant: 0.76`). Read-only tap; never re-emits to WebRTC. | `source -> analyser` (`smoothingTimeConstant: 0.72`) + `source -> highpass -> compressor -> outGain -> MediaStreamAudioDestinationNode` even in `"passthrough"` (`src/avatar-audio-pipeline.js:105-143, 171-178`). | `source -> analyser` via `audio-capture.js`; bypasses `avatar-audio-pipeline.js` so `audio.mode` (`studio`/`mute`) has no effect. |
| **Hardware track `ended` & call mute handling** | `audioTrack.addEventListener("ended", ...)` stops capture and resets analyzer (`src/audio-capture.js:266-272`, `index.html:2107-2109`). | None. No `"ended"` / `"mute"` listener on `inputStream`, and ignores `outTrack.enabled === false` when muted in call UI (`src/avatar-audio-pipeline.js:219-235`). | `"ended"` handled by `audio-capture.js`; ignores `settings.audio.mode === "mute"`. |
| **Multi-session / multi-frame routing** | Single controller; `startMic()` stops previous stream first (`src/audio-capture.js:286`). | Last-writer-wins `primaryAudioPipeline` per window/frame; isolated across `all_frames: true` iframes; `outTrack.clone()` breaks `stop()` teardown (`src/avatar-media-bridge.js:230, 521-534`). | Single controller in popup. |
| **Feature analysis & GPU upload** | `analyzer.update(..., dt)` + `packAudioTextureData` + `uploadAudioTexture` in `rAF` (`index.html:2621-2653`). | Runs `audioReader()`, `analyzer.update(..., dt)`, and `uploadAudioTexture` even when `audio.reactive === false`; uncaught throw stops `tickRaf` (`src/avatar-engine.js:359-390, 544-556`). | Same `createAvatarEngine` loop (`extension/popup.js:450-455`). |
| **Device picker, meter & error visibility** | `#audio-device` dropdown, 24-bar `#audio-meter`, `#audio-status` live/error banner (`index.html:470-488, 2229-2256`). | No mic selector, no level meter, no `lastAudioError` or `AudioContext.state` in `AvatarBridgeStatus` (`src/avatar-media-bridge.js:51-59, 321-329`). | Shows `res.error` in `#popup-error`; no mic selector, no level meter, single one-shot `refreshTabStatus()` (`extension/popup.js:185-206, 471`). |

---

## Critical Findings

### 1. Gesture-blocked / `"interrupted"` `AudioContext` silently feeds all-zero buffers as "live audio" (trapping Voice Orb in dim standby)
- **Locations**: `src/avatar-audio-pipeline.js:96-103, 127-143, 219-235`, `src/avatar-engine.js:359-380`, `src/avatar-media-bridge.js:328`
- **What happens**:
  1. Call apps frequently invoke `navigator.mediaDevices.getUserMedia({ audio: true })` automatically on lobby entry, after redirect, or after async permission/device checks where user activation has expired. Inside `createAvatarAudioPipeline()` (`src/avatar-audio-pipeline.js:96-103`), `new Ctor()` is created suspended and `ensureContextRunning()` calls `Promise.resolve(audioCtx.resume()).catch(() => {})` without awaiting or registering a one-shot `pointerdown`/`keydown` resume listener.
  2. `ensureContextRunning()` (`line 99`) only checks `audioCtx.state === "suspended"`. On Safari/WebKit (macOS and iOS, especially when Bluetooth/AirPods switch to HFP call profile or a system audio interruption occurs), `AudioContext.state` transitions to `"interrupted"`, which `ensureContextRunning()` never recovers from. No `statechange` listener is attached.
  3. `readSamples()` (`lines 219-235`) never checks `audioCtx.state !== "running"`. While the context is suspended or interrupted, `analyser.getByteFrequencyData(freqData)` fills all `0`s and `getByteTimeDomainData(timeData)` fills `128`, yet `readSamples()` returns a non-null `AvatarAudioSamples` object. `avatar-engine.js:360` therefore sets `audioActive = true` (`u_audioActive = 1.0`), which in Voice Orb (`src/shaders/avatar-shaders.js:479`) locks `lightLevel` at `0.24` standby while never responding to speech. Calling `audioCtx.resume()` on every `rAF` tick (`line 221`) cannot unlock autoplay-blocked contexts outside a user gesture.
  4. `analyser` is connected as a dead-end leaf (`source.connect(analyser)`, `line 128`) without routing to `audioCtx.destination`. On WebKit/Safari and when a call app hasn't attached `destination.stream` to an active sink yet (e.g., pre-join preview), an unpulled Web Audio graph can continue returning all-zero samples even after `resume()`.

### 2. `shouldInterceptAudio()` ignores `"virtual-device"` mode, breaks call-app AEC via `MediaStreamAudioDestinationNode`, and leaks unwrapped/un-acquired audio on toggle or cross-frame calls
- **Locations**: `src/avatar-media-bridge.js:130-152, 230, 491-502, 602-648, 682-699`, `src/avatar-audio-pipeline.js:112-143, 171-179`, `extension/manifest.json:49, 60`
- **What happens**:
  1. **Ignores `interceptMode === "virtual-device"`**: Unlike `shouldInterceptVideo()` (`line 135`, which checks `settings.interceptMode === "replace"`), `shouldInterceptAudio()` (`lines 145-152`) checks only `settings.enabled && (settings.audio.reactive || settings.audio.mode !== "passthrough")`. Because `enabled` and `audio.reactive` both default to `true` (`src/avatar-settings.js:103, 127`), selecting **Virtual Device Only** still forcibly intercepts **every** `getUserMedia({ audio })` request on every HTTPS site—contrary to the Options page promise (`extension/options.html:38`).
  2. **Destructive WebRTC AEC breakage & pre-FFT voice processing**: Returning `destination.stream.getAudioTracks()[0]` (`MediaStreamAudioDestinationNode`) instead of the native mic track disables Chromium's built-in WebRTC hardware/software Acoustic Echo Cancellation against remote call playback. Remote participants' voices bleed back into the user's mic and falsely animate the user's Voice Orb / Singularity avatar. Even in `"passthrough"` mode (`src/avatar-audio-pipeline.js:132-142, 171-178`), the outgoing call mic is still routed through `BiquadFilterNode` (10 Hz highpass) + `DynamicsCompressorNode` (which adds ~6 ms Chromium lookahead delay and soft-clipping even at `ratio: 1`) + `GainNode` + `MediaStreamAudioDestinationNode`. Simultaneously, because call apps request `autoGainControl: true` and `noiseSuppression: true`, the signal reaching `analyser` is already heavily gated/compressed before `computeBands()`.
  3. **No audio acquisition on video-only calls or mid-call `audio.reactive` enable**: `createAudioSession()` only runs inside intercepted `getUserMedia({ audio })` (`line 628`). If the user joins muted (video-only `getUserMedia`) or turns on **Audio Reactive Shader** mid-call after joining with `reactive: false` and `mode: "passthrough"`, `updateSettings()` (`lines 682-699`) has no `syncAudio()` equivalent and `primaryAudioPipeline` stays `null` permanently.
  4. **Cross-iframe isolation**: `extension/manifest.json:49, 60` injects `page-bridge.js` with `"all_frames": true`. Because `primaryAudioPipeline` (`src/avatar-media-bridge.js:230`) is a per-window closure variable, call platforms that acquire audio and video in different iframes never connect the audio reader to the video `AvatarEngine`.

### 3. Incomplete virtual-mic constraint sanitization breaks `getUserMedia`, leaks `micStream` on pipeline failure, and splits combined `{ audio, video }` prompts
- **Locations**: `src/avatar-media-bridge.js:84-121, 491-503, 572-589, 619-648, 661-672`
- **What happens**:
  1. `enumerateDevices()` advertises the virtual mic with `deviceId: "shader-avatar-mic"` and `groupId: "shader-avatar-group"` (`lines 575-576`). `extractRequestedDeviceId()` and `stripVirtualDeviceId()` (`lines 84-121`) only inspect top-level `trackConstraint.deviceId`. They miss `groupId`, `sourceId`, `advanced: [{ deviceId }]`, `mandatory.sourceId` / `mandatory.deviceId`, and `optional: [{ sourceId }]`. When a call app sends `{ groupId: { exact: "shader-avatar-group" } }` or legacy `mandatory` constraints, `rawGetUserMedia` throws `OverconstrainedError`. Unlike `syncCamera()`, `createAudioSession()` has **no fallback retry** (`{ audio: true }`) and rejects the call app's `getUserMedia()`, breaking the user's microphone.
  2. `createAudioSession()` (`lines 493-502`) never validates `micStream.getAudioTracks().length > 0` before calling `pipelineFactory(micStream, ...)`, and does **not** wrap `pipelineFactory(...)` in `try/catch` to stop `micStream` tracks if `AudioContext` creation or `createMediaStreamSource()` throws. In `getUserMedia()`'s `catch` (`lines 661-671`), `createdAudio` is still `null` and `micStream` is not in `combinedTracks`, so the hardware microphone stays active and leaked until the tab closes.
  3. For standard combined calls (`getUserMedia({ audio: true, video: true })`), `getUserMedia()` (`lines 620-648`) splits the request into two separate sequential `rawGetUserMedia` calls (`audio` first, then `video` or `syncCamera()`), triggering back-to-back permission prompts and risking user-gesture expiration before the second call.

### 4. Multi-session `primaryAudioPipeline` hijacking, `outTrack.clone()` teardown bug, missing `ended` listeners, and call-app mute blindness
- **Locations**: `src/avatar-media-bridge.js:226-231, 491-538`, `src/avatar-audio-pipeline.js:219-235, 249-280`
- **What happens**:
  1. **Last-writer-wins hijacking**: Every `createAudioSession()` unconditionally overwrites `primaryAudioPipeline = pipeline` (`src/avatar-media-bridge.js:522`). When a call app opens a temporary audio probe (mic-level test in settings, speaking-while-muted check, device picker preview), it hijacks the shader's audio reader from the main call mic.
  2. **`outTrack.clone()` breaks live call audio**: `createAudioSession()` only patches `outTrack.stop` on the original `MediaStreamTrack` instance (`lines 525-534`). WebRTC apps (Google Meet, LiveKit, Zoom Web, Discord) routinely clone tracks (`const t = track.clone(); track.stop();`) when transitioning from lobby preview to an `RTCPeerConnection`. Stopping the original calls `entry.dispose()`, which closes the `AudioContext` and stops the hardware mic (`ownsInputTracks: true`), **silencing the cloned track in the live call**. Conversely, if an app calls `MediaStreamTrack.prototype.stop.call(outTrack)`, `entry.dispose()` never runs and leaks the mic and `AudioContext`.
  3. **No hardware `ended` listener**: Unlike `src/audio-capture.js:266-272`, `createAvatarAudioPipeline` never listens for `"ended"` on `inputStream.getAudioTracks()[0]`. If a USB/Bluetooth mic disconnects or OS permission is revoked, `pipeline.isDisposed()` stays `false`, `getStatus().audioReactiveRunning` stays `true`, and `primaryAudioPipeline` never fails over to another live session in `audioSessions`.
  4. **Call-app mute button blindness (privacy issue)**: Clicking Mute in Google Meet, Zoom, or Teams sets `outTrack.enabled = false` rather than calling `pipeline.setMode("mute")`. Because `analyser` taps the raw `source` (`src/avatar-audio-pipeline.js:128`) and `readSamples()` (`line 222`) only checks `mode === "mute"`, the avatar shader continues visibly reacting to the user's voice over the video stream while the user believes they are muted.

---

## High Findings

### 5. Extension popup **Test Mic** fails on first-time permission prompts, bypasses `avatar-audio-pipeline.js`, and conflicts with `audio.reactive`
- **Locations**: `extension/popup.js:86-94, 264-275, 300-308, 434-438`, `extension/options.html:23-51`
- **What happens**:
  1. Clicking **Test Mic** (`extension/popup.js:300-308`) calls `audioCapture.startMic()` directly inside the toolbar popup. In Chrome, Edge, and Safari, opening a first-time OS/browser microphone permission prompt from an extension popup dismisses the popup (triggering `unload` -> `audioCapture.destroy()` at `lines 434-438`) or rejects immediately with `NotAllowedError`, and `extension/options.html` provides no tab-hosted mic permission grant flow.
  2. The popup uses `createAudioCaptureController` (`extension/popup.js:86-94`) rather than `createAvatarAudioPipeline`, so changing **Mic Mode** (`#audio-mode`, `lines 267-269`) to **Mute (Standby)** or **Studio Voice** has zero effect on the popup preview—misrepresenting how Mute dims Voice Orb on a real call.
  3. If **Audio Reactive Shader** (`#audio-reactive`) is unchecked, clicking **Test Mic** activates microphone capture with no warning while `computeFrameAudioUniforms` suppresses reactivity (`u_audioActive = 0.0`), making the preview appear broken.

### 6. Async `SETTINGS_REQUEST` race at `document_start` intercepts or unmutes early `getUserMedia` calls with default settings
- **Locations**: `src/avatar-settings.js:101-132`, `src/extension/page-bridge-entry.js:53-83`, `extension/content-script.js:39-53, 88-90, 115-117`, `src/avatar-media-bridge.js:145-152, 682-699`
- **What happens**:
  1. `page-bridge.js` boots at `"run_at": "document_start"` with `DEFAULT_AVATAR_SETTINGS` (`enabled: true`, `audio.reactive: true`, `audio.mode: "passthrough"`).
  2. Stored user settings arrive asynchronously over `SETTINGS_REQUEST` -> `area.get(STORAGE_KEY)` -> `SETTINGS_UPDATE`.
  3. If a call page invokes `getUserMedia({ audio: true })` before `SETTINGS_UPDATE` arrives:
     - Users who had `enabled: false` or `audio.reactive: false` still have their mic intercepted into an `AvatarAudioPipeline`, and `updateSettings()` (`lines 682-699`) never tears down or unwraps existing `audioSessions` when `enabled` becomes `false`.
     - Users who had `audio.mode: "mute"` briefly transmit unmuted `"passthrough"` audio until `SETTINGS_UPDATE` triggers `entry.pipeline.setMode("mute")`.

### 7. `avatar-engine.js` slows audio DSP under `reducedMotion`, samples live mic even when `audio.reactive === false`, and freezes on `audioReader` / `uploadAudioTexture` throws
- **Locations**: `src/avatar-engine.js:352-395, 531-556`, `src/audio-analysis.js:213-241`
- **What happens**:
  1. `dt = rawDt * motionScale` (`0.22` under `reducedMotion`, `src/avatar-engine.js:354-355`) is passed into `analyzer.update(..., dt)` (`line 373`, and identically in `index.html:2613-2633`). This slows attack, release, baseline adaptation, and beat-pulse decay by `4.5×`, making audio envelopes sluggish instead of only scaling visual camera motion.
  2. When `settings.audio.reactive === false` (`shaderAudioEnabled === false`), `renderFrame()` (`lines 359-380`) still invokes `audioReader()`, runs `analyzer.update()`, and packs + uploads live mic FFT/waveform bytes to `u_audioTex` every frame. Furthermore, if `audioReader()` transiently returns `null`, `analyzer.reset()` is never called inside `renderFrame()`, leaving stale `bassAvg`/envelope history.
  3. `renderFrame(now)` runs **before** `rafId = requestAnimationFrame(tickRaf)` (`lines 553-555`) with no `try/catch` around `audioReader()` (`line 359`) or `uploadAudioTexture()` (`line 380`). Any transient error (e.g., WebGL context loss or invalidated `AnalyserNode`) permanently halts the render loop.
  4. When the call tab is backgrounded (`doc.hidden === true`), `restartBackgroundTimer()` (`lines 531-538`) relies on `setInterval`, which browsers clamp to `>= 1000 ms` in throttled background tabs (while `rawDt` is clamped to `0.1 s` at `line 352`), dropping audio sampling to 1 Hz and missing speech syllables.

---

## Medium Findings

### 8. Zero audio error/state observability in popup status, no mic device selector, and no live level meter
- **Locations**: `src/avatar-media-bridge.js:51-59, 313-330`, `extension/popup.js:185-206, 471`, `extension/popup.html:149-174`
- **What happens**:
  - `AvatarBridgeStatus.audioReactiveRunning` (`src/avatar-media-bridge.js:328`) reports `true` whenever `primaryAudioPipeline && !primaryAudioPipeline.isDisposed()`, even if `audioCtx.state` is `"suspended"`/`"interrupted"`, the mic track has `readyState === "ended"`, `settings.audio.reactive` is `false`, or `mode === "mute"`.
  - `popup.js` calls `refreshTabStatus()` only **once** during `init()` (`line 471`) and only displays `${s.activeAudioPipelines} audio` (`line 198`), never exposing `audioReactiveRunning`, `AudioContext` state, or audio errors.
  - Unlike the local app (`#audio-device` and `#audio-meter` in `index.html:472-476`), the extension offers no physical microphone selector and no live input level meter in `popup.html`, leaving users blind when the wrong default input device is selected or silent.

### 9. Dead bundle bloat (`src/audio-capture.js` in `page-bridge.js`), `smoothingTimeConstant` drift, and stream leak in `audio-capture.js`
- **Locations**: `scripts/build-extension.js:18-29`, `src/avatar-audio-pipeline.js:10, 87`, `src/audio-capture.js:14, 234-255`
- **What happens**:
  - `scripts/build-extension.js:20` bundles the entire 412-line `src/audio-capture.js` into `extension/page-bridge.js` solely for the 4-field `ANALYSER_CONFIG` object, while `src/avatar-audio-pipeline.js:87` overrides `smoothingTimeConstant` to `0.72` (diverging from `ANALYSER_CONFIG.smoothingTimeConstant = 0.76`).
  - In `src/audio-capture.js:235-252`, `attachStream()` stops `nextStream` tracks if `!AudioContextClass`, but if `new AudioContextClass()`, `await ctx.resume()`, or `ctx.createMediaStreamSource(nextStream)` throws, neither `nextStream`'s tracks nor `ctx` are cleaned up (affecting both the local app and popup preview).

---

## Advisory Remediation Order

1. **Preserve native WebRTC mic + AEC in `"passthrough"` mode & fix `shouldInterceptAudio()` (`src/avatar-media-bridge.js`, `src/avatar-audio-pipeline.js`)**:
   - Respect `settings.interceptMode === "virtual-device"` inside `shouldInterceptAudio()` unless `VIRTUAL_MIC_ID` is explicitly requested.
   - In `"passthrough"` mode, return the native `micStream` audio track untouched (preserving browser WebRTC AEC and zero added latency) and tap a cloned track (`micTrack.clone()`) into an analysis-only `AudioContext` + `AnalyserNode`; only route through `MediaStreamAudioDestinationNode` when `"studio"` or `"mute"` DSP is required (or apply `outTrack.enabled = false` for `"mute"`).
   - Mirror call-app mute (`!outTrack.enabled` or `inputTrack.muted`) inside `readSamples()` so muted users do not animate their avatar over video.
2. **Harden `AudioContext` lifecycle & track/error cleanup (`src/avatar-audio-pipeline.js`, `src/avatar-media-bridge.js`)**:
   - Register one-shot user-gesture (`pointerdown`/`keydown`) unlock listeners and an `audioCtx.onstatechange` handler covering both `"suspended"` and `"interrupted"` states; have `readSamples()` return `null` when `audioCtx.state !== "running"` or the input track is ended.
   - Add an `"ended"` listener on `inputStream.getAudioTracks()[0]` to dispose and fail over `primaryAudioPipeline` to the next live session; guard `pipelineFactory()` in `try/catch` to stop `micStream` on failure; track clones safely instead of relying solely on `outTrack.stop` monkey-patching.
3. **Complete virtual-mic constraint sanitization & fallback (`src/avatar-media-bridge.js`)**:
   - Extend `extractRequestedDeviceId()` / `stripVirtualDeviceId()` to handle `groupId`, `sourceId`, `advanced`, `mandatory`, and `optional`; validate `micStream.getAudioTracks().length > 0`; retry with `{ audio: true }` on `OverconstrainedError` before rejecting; avoid splitting combined `{ audio, video }` calls unnecessarily.
4. **Harden `avatar-engine.js` & observability (`src/avatar-engine.js`, `src/avatar-media-bridge.js`, `extension/popup.js`)**:
   - Pass `rawDt` (not `reducedMotion`-scaled `dt`) to `analyzer.update()`, skip `audioReader()`/upload and reset `analyzer` when `!settings.audio.reactive` or `samples === null`, and wrap `renderFrame` audio/upload calls in `try/catch` with `requestAnimationFrame` scheduled safely.
   - Expose `audioContextState` and `lastAudioError` in `AvatarBridgeStatus`, poll/refresh tab status in `popup.js`, and add a lightweight level meter + mic permission onboarding link on `options.html` (opening a tab when popup `getUserMedia` is denied/dismissed).
   - Wire `popup.js`'s preview through `settings.audio.mode` (e.g., honoring `"mute"` standby) and extract `ANALYSER_CONFIG` into a tiny shared constant module (or `src/audio-analysis.js`) so `page-bridge.js` does not bundle unused `src/audio-capture.js` code.

---

## Verification Checklist (Reproducing Locally vs. Extension)
- Load the unpacked extension in Chrome and Safari, join a test WebRTC call page (`https://meet.google.com` or a local HTTPS `getUserMedia` test harness), and inspect `AudioContext` state + `AnalyserNode` output when `getUserMedia({ audio: true })` runs automatically on lobby load without a preceding click.
- Set **Call Mode** to **Virtual Device Only** in `popup.html`, call `navigator.mediaDevices.getUserMedia({ audio: true })` on a test page, and verify whether `stream.getAudioTracks()[0].label` is `"MediaStreamAudioDestinationNode"` (confirming unwanted interception despite Virtual Device Only mode).
- Mute the microphone inside the call app UI (`track.enabled = false`) and speak: verify whether Voice Orb / Singularity continues animating while muted.
- Clone the returned audio track (`const c = track.clone(); track.stop();`) and verify whether `c` goes silent because `entry.dispose()` stopped the underlying hardware mic.
- In a fresh Chrome/Safari profile (no prior extension mic grant), open `popup.html` and click **Test Mic** to reproduce popup dismissal / `NotAllowedError`, and toggle **Mic Mode -> Mute (Standby)** to confirm the popup preview ignores `settings.audio.mode`.
