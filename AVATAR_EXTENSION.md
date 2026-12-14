# Shader Avatar Browser Extension — Voice Orb & Singularity

## 1. Product Vision

Turn the **Voice Orb** and **Singularity** WebGL2 (GLSL ES 3.00) fragment shaders from this project into a **portable, client-side browser extension** that acts as your personal audio-reactive video and audio avatar wherever you join a video call in the browser—including Google Meet, Zoom Web, Microsoft Teams Web, Discord Web, Slack Huddles, Jitsi Meet, Gather, and any generic WebRTC web app.

Instead of installing OS-level virtual camera drivers or uploading media to external servers, the extension intercepts `navigator.mediaDevices` inside the browser tab and renders your chosen GLSL avatar directly into the outgoing WebRTC `MediaStream` on your local GPU:

- **Voice Orb** (`#voice`): A calm, studio-lit 3D liquid glass sphere tuned for human speech frequencies (`mid` + `rms` + waveform rings) that **smoothly dims into a low-lit standby glow during silence** and illuminates as you speak.
- **Singularity** (`#singularity`): A curved-spacetime black hole with gravitationally lensed stars, Doppler-beamed accretion plasma filaments driven by live FFT spectrum, and a waveform-rippled photon ring.
- **Optional Camera Layering & Privacy Blur**: Optionally composites your webcam beneath the shader using `fs-composite` with **Privacy Blur** (`u_cameraBlur` mipmap + wide-radius Gaussian disc) enabled by default so identifying room details become an ambient color wash.
- **Outgoing Audio Conditioning**: Routes your microphone through an optional Web Audio chain (**Clean Passthrough**, **Studio Voice** high-pass + gentle compression, or **Mute / Standby**) while feeding live FFT and oscilloscope data into the active shader.
- **100% Local & Portable**: Zero external network requests, zero telemetry, synced preferences via `chrome.storage.sync` (with `local` fallback), plus JSON profile export/import.

---

## 2. Target Architecture

```mermaid
flowchart LR
  subgraph Page["Call Page (MAIN World)"]
    APP["WebRTC Call App\n(Meet / Zoom / Teams / Discord)"]
    BRIDGE["page-bridge.js\n(enumerateDevices + getUserMedia Wrapper)"]
    CAM["Optional Real Webcam\n(getUserMedia video)"]
    MIC["Real Microphone\n(getUserMedia audio)"]
    AUD["AvatarAudioPipeline\n(AnalyserNode FFT/Wave + passthrough/studio/mute)"]
    ENG["AvatarEngine\n(WebGL2 Voice Orb / Singularity + fs-composite)"]
  end

  subgraph Ext["Extension UI & Sync (ISOLATED World / Popup)"]
    CS["content-script.js\n(Storage & Tab Status Bridge)"]
    STORE["chrome.storage.sync\n(Avatar Settings & Profile)"]
    POPUP["popup.html / popup.js\n(Live WebGL2 Preview + Real-Time Controls)"]
  end

  MIC --> AUD
  AUD -->|"FFT + Waveform + RMS"| ENG
  AUD -->|"Outgoing Audio Track\n(MediaStreamAudioDestinationNode)"| BRIDGE
  CAM -->|"Optional Texture (TEXTURE1)\n+ Privacy Blur"| ENG
  ENG -->|"Outgoing Video Track\n(canvas.captureStream(fps))"| BRIDGE
  BRIDGE -->|"MediaStream [video, audio]"| APP

  POPUP <-->|"Live Settings / Export / Import"| STORE
  STORE <--> CS
  CS <-->|"window.postMessage"| BRIDGE
```

---

## 3. Refactor Map

To eliminate shader duplication and share rendering, audio, and camera-compositing logic cleanly between the standalone demo (`index.html`) and the browser extension (`extension/`), the codebase is factored into single-responsibility ES modules:

| Module / File | Role | Consumers |
| --- | --- | --- |
| `src/shaders/avatar-shaders.js` | Single source of truth for `VERTEX_SHADER`, `VOICE_ORB_FRAGMENT_SHADER`, `SINGULARITY_FRAGMENT_SHADER`, `COMPOSITE_FRAGMENT_SHADER`, camera defaults, and palette/parameter metadata | `index.html`, `src/avatar-engine.js`, `tests/shader-contract.test.js` |
| `src/avatar-settings.js` | Versioned (`version: 1`) avatar settings schema, clamping/sanitization, nested merge, resolution helpers, and JSON export/import | `src/avatar-engine.js`, `src/avatar-media-bridge.js`, `extension/popup.js`, `extension/background.js`, `extension/content-script.js` |
| `src/avatar-audio-pipeline.js` | Web Audio graph (`AnalyserNode` + `BiquadFilterNode` high-pass + `DynamicsCompressorNode` + `GainNode` + `MediaStreamAudioDestinationNode`) supporting `passthrough`, `studio`, and `mute` modes | `src/avatar-media-bridge.js`, `tests/avatar-audio-pipeline.test.js` |
| `src/avatar-engine.js` | Reusable headless/canvas WebGL2 renderer compiling `voice`, `singularity`, and `composite` programs, managing `TEXTURE0`/`TEXTURE1`/`TEXTURE2`, hybrid `rAF` + background `setInterval` keep-alive, and `captureStream(fps)` | `src/avatar-media-bridge.js`, `extension/popup.js` |
| `src/avatar-media-bridge.js` | Dependency-injected `navigator.mediaDevices` bridge (`enumerateDevices` + `getUserMedia`) with virtual device entries, shared audio bus, lazy webcam start/stop, and mid-call live updates | `src/extension/page-bridge-entry.js`, `tests/avatar-media-bridge.test.js` |
| `src/extension/page-bridge-entry.js` | `MAIN`-world bootstrapper installing `createAvatarMediaBridge` on `navigator.mediaDevices` and relaying `window.postMessage` settings/status messages | `scripts/build-extension.js` -> `extension/page-bridge.js` |
| `index.html` | Imports extracted shaders from `./src/shaders/avatar-shaders.js` instead of embedding duplicate GLSL `<script>` blocks | Standalone 5-shader web app |
| `scripts/build-extension.js` | Zero-dependency Deno packager that bundles `extension/page-bridge.js`, syncs ES modules into `extension/lib/`, and generates PNG icons | `extension/` |
| `extension/` | Self-contained unpacked Manifest V3 browser extension (`manifest.json`, `background.js`, `content-script.js`, `popup.html`, `popup.css`, `popup.js`, `page-bridge.js`, `lib/`, `icons/`) | Chrome, Edge, Brave, Arc |

---

## 4. Key Engineering Decisions

### 4.1 CSP-Safe Manifest V3 Dual-World Injection
Strict Content Security Policies on sites like Google Meet and Microsoft Teams block inline `<script>` tags and dynamically injected `chrome-extension://` ES module `<script>` tags when page scripts race at `document_start`. To guarantee `navigator.mediaDevices` is wrapped before any call framework caches references:
- `page-bridge.js` is registered in `extension/manifest.json` with `"world": "MAIN"` and `"run_at": "document_start"` across `"all_frames": true`, bundled as a self-contained classic IIFE with zero external module fetches.
- `content-script.js` runs in `"world": "ISOLATED"` at `"document_start"`, reading `chrome.storage.sync` (with `chrome.storage.local` fallback) and exchanging structured `window.postMessage` messages tagged with `source: "shader-avatar-extension"`.

### 4.2 Coordinating Separate `{ video }` and `{ audio }` Requests
Many WebRTC apps call `getUserMedia({ audio: true })` and `getUserMedia({ video: true })` in separate calls (or re-acquire video when switching cameras). `createAvatarMediaBridge` maintains a **shared per-tab audio bus**:
- Whenever an active `AvatarAudioPipeline` is created for an intercepted microphone request, its `readSamples` callback is wired into all active `AvatarEngine` video sessions in that tab.
- If a video avatar session starts after the mic was already opened, it immediately attaches to the active audio pipeline.
- Stopping the returned outgoing tracks tears down only their respective session/pipeline and stops underlying hardware tracks cleanly.

### 4.3 Background-Tab Keep-Alive for `captureStream(fps)`
Browsers throttle `requestAnimationFrame` to 0–1 FPS when the user switches away from a call tab (for example, to check notes or share a screen). `AvatarEngine` uses a hybrid loop:
- `requestAnimationFrame` paced to the target FPS (`24`, `30`, or `60`) while the document is visible.
- Automatic `setInterval` fallback whenever `document.hidden === true` (listening to `visibilitychange`) so the WebGL2 canvas continues emitting smooth frames into `canvas.captureStream(fps)` even in a backgrounded tab.

### 4.4 Privacy-by-Default & Hardware Lifecycle
- **No external network permissions**: `manifest.json` requests only `"storage"`—no `<all_urls>` host network XHR permissions, no remote scripts.
- **Camera off by default**: `DEFAULT_AVATAR_SETTINGS.camera.enabled` is `false`. The real webcam is never requested until the user explicitly turns on the **Camera Layer** toggle.
- **Privacy Blur on by default**: `camera.blur` defaults to `true`, downsampling the camera feed through WebGL2 mipmaps (`TEXTURE_MIN_FILTER = LINEAR_MIPMAP_LINEAR`) and a wide-radius Gaussian kernel in `fs-composite` before blending.
- **Immediate teardown**: Disabling the camera layer mid-call or stopping the call's video track immediately calls `.stop()` on the underlying hardware `MediaStreamTrack` so the webcam LED turns off right away.

---

## 5. Build, Test & Unpacked Installation

### Build the Extension Bundle
Requires [Deno](https://deno.com/) (zero external packages):

```bash
deno run --allow-read --allow-write scripts/build-extension.js
```

This generates:
- `extension/page-bridge.js` (deterministic IIFE bundle from `src/`)
- `extension/lib/*` (ES modules used by `extension/popup.js`)
- `extension/icons/icon-{16,48,128}.png`

### Package for Chrome Web Store Submission
```bash
deno run --allow-read --allow-write scripts/package-cws.js
```

This builds `extension/`, generates CWS-compliant graphics in `store/assets/`, audits `manifest.json` and all `.js`/`.html` files for MV3 security policies, and produces:
- `dist/cws/shader-avatar-cws-v1.0.0.zip` (ready to upload to the Chrome Web Store Developer Dashboard)
- `dist/cws/release-manifest.json` (SHA-256 checksums for the archive, every entry, and store graphics)

See [store/STORE_LISTING.md](./store/STORE_LISTING.md) and [store/PRIVACY_POLICY.md](./store/PRIVACY_POLICY.md) for copy-paste CWS dashboard metadata, permission justifications, and reviewer test steps.

### Build for Safari (macOS & iOS)
```bash
deno run --allow-read --allow-write --allow-run scripts/build-safari.js
```
See [SAFARI_EXTENSION.md](./SAFARI_EXTENSION.md) for Safari/WebKit compatibility architecture, Xcode project conversion, and unsigned Safari testing instructions.

### Run Automated Tests & Type Checks
```bash
# Run all unit, contract, accessibility, and extension package tests
deno test --allow-read

# Type-check JSDoc annotations across src/ and scripts/
deno check src/audio-analysis.js src/audio-capture.js src/audio-gpu.js src/camera-capture.js src/camera-gpu.js src/shaders/avatar-shaders.js src/avatar-settings.js src/avatar-audio-pipeline.js src/avatar-engine.js src/avatar-media-bridge.js src/extension/page-bridge-entry.js scripts/build-extension.js
```

### Load Unpacked in Chrome / Edge / Brave / Arc
1. Run `deno run --allow-read --allow-write scripts/build-extension.js` (or use the pre-built `extension/` directory).
2. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
3. Enable **Developer mode**.
4. Click **Load unpacked** and select the `extension/` folder in this repository.
5. Open a video call (Google Meet, Discord Web, Teams Web, Jitsi, etc.), click the **Shader Avatar** extension icon to pick **Voice Orb** or **Singularity**, tweak palettes or audio/camera options live, and join your call.
6. In **Replace Default Camera** mode, your call app automatically receives your GLSL avatar on its default camera; in **Virtual Device Only** mode, select **Shader Avatar Camera (Voice Orb / Singularity)** and **Shader Avatar Mic** from the call's device picker.
