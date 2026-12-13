# Client-Side Distribution & Virtual Avatar Packaging Plan

## 1. Product Vision

Package the WebGL2 audio-reactive & camera-layered shader suite as a **portable, client-side virtual avatar** that users can install and take with them into **voice and video calls** (Google Meet, Zoom, Microsoft Teams, Discord, Slack Huddles, FaceTime, WebRTC apps).

### Core Principles
- **100% Client-Side & Private**: All WebGL2 rendering, FFT/waveform analysis, camera compositing, and privacy blurring execute locally on the user's GPU. No video, audio, or telemetry ever leaves the device.
- **Zero-Build Core Runtime**: Keep the existing native ES module + WebGL2 architecture (`index.html` + `src/*.js`) with zero heavyweight runtime dependencies, packaged cleanly via **Deno** (`deno` is already installed on this machine; no Node/npm required for core packaging).
- **Optional Camera & Microphone**: Both inputs remain strictly opt-in—users can run as a pure audio-reactive voice avatar (e.g., **Voice Orb**), a blurred ambient camera avatar (**Blur Camera**), or a full camera + shader AR overlay.
- **Portable Avatar Identity**: Users can save, export, and import their avatar preset (shader, palette, blend mode, opacity, camera blur/mirror, audio reactivity) and carry it across devices.

---

## 2. Target Architecture

```mermaid
flowchart LR
  subgraph Inputs["Optional Local Inputs"]
    CAM["Webcam Video\n(getUserMedia video)"]
    MIC["Microphone / Loopback\n(getUserMedia audio)"]
  end

  subgraph Engine["WebGL2 Shader Avatar Engine (Client-Side)"]
    GPU["Active Shader + fs-composite\n(Audio FFT/Wave + Optional Camera + Privacy Blur)"]
    AUD["Outgoing Audio Chain\n(Web Audio Analyser + Optional Voice FX / Gate)"]
    PROF["Portable Avatar Profile\n(localStorage + .json Export/Import)"]
  end

  subgraph Outputs["Outgoing Call Streams"]
    VID_OUT["Outgoing Video Track\nglcanvas.captureStream(30)"]
    AUD_OUT["Outgoing Audio Track\nMediaStreamAudioDestinationNode"]
  end

  subgraph Targets["Client-Side Distribution Targets"]
    PWA["Tier 1: Installable PWA\n(dist/web-pwa/) + Clean Feed"]
    EXT["Tier 2: Browser Extension (MV3)\n(dist/extension/) -> Meet / Discord / Teams Web"]
    DESK["Tier 3: Native Virtual Camera\n(dist/desktop/) -> Zoom / FaceTime / Desktop Apps"]
  end

  CAM --> GPU
  MIC --> AUD
  AUD -->|"FFT + Waveform + RMS"| GPU
  PROF --> GPU
  GPU --> VID_OUT
  AUD --> AUD_OUT
  VID_OUT --> PWA
  AUD_OUT --> PWA
  VID_OUT --> EXT
  AUD_OUT --> EXT
  VID_OUT --> DESK
  AUD_OUT --> DESK
```

---

## 3. Distribution Folder Structure

All distributable artifacts will be generated into a dedicated, self-contained **`dist/`** directory (completely separate from development files, `tests/`, and `.DS_Store`), built reproducibly by a Deno packaging script (`scripts/package-dist.js`).

```text
shaders/
├── index.html                        # Source app
├── src/                              # Source ES modules
├── tests/                            # Deno unit & contract tests (dev-only)
├── scripts/
│   └── package-dist.js               # Zero-dependency Deno build & packaging script
└── dist/                             # <-- Separate distribution output folder
    ├── manifest.json                 # Build metadata (version, SHA-256 checksums, timestamp)
    ├── web-pwa/                      # Tier 1: Installable Client-Side PWA & Static Bundle
    │   ├── index.html
    │   ├── manifest.webmanifest      # PWA install metadata (standalone window, icons, theme)
    │   ├── sw.js                     # Offline cache-first Service Worker
    │   ├── assets/
    │   │   ├── icon-192.png
    │   │   ├── icon-512.png
    │   │   └── icon-maskable.svg
    │   ├── src/
    │   │   ├── audio-analysis.js
    │   │   ├── audio-capture.js
    │   │   ├── audio-gpu.js
    │   │   ├── camera-capture.js
    │   │   ├── camera-gpu.js
    │   │   ├── avatar-stream.js      # Outgoing video + audio MediaStream composer
    │   │   └── avatar-profile.js     # Portable avatar preset persistence & JSON export/import
    │   ├── launch.command            # Double-click local HTTPS/localhost launcher (macOS)
    │   ├── launch.bat                # Double-click local launcher (Windows)
    │   └── INSTALL.md                # End-user installation & call setup guide
    ├── extension/                    # Tier 2: Browser Extension (Manifest V3) for Web Calls
    │   ├── manifest.json             # MV3 extension manifest
    │   ├── popup.html                # Quick avatar switcher & toggle popup
    │   ├── sandbox.html              # Offscreen/iframe WebGL2 renderer host
    │   ├── content-inject.js         # Injects page-level mediaDevices virtual device bridge
    │   ├── page-bridge.js            # Exposes "Shader Avatar Camera" & "Shader Avatar Mic"
    │   ├── background.js             # Extension lifecycle & profile sync
    │   └── src/                      # Shared engine modules copied at package time
    ├── desktop/                      # Tier 3: Native Desktop & Virtual Camera Bridge
    │   ├── README.md                 # macOS CMIOExtension & OBS Virtual Camera setup guide
    │   └── macos-cmio/               # Swift CoreMediaIO virtual camera + WKWebView scaffold
    └── archives/                     # Versioned release bundles ready for upload/sharing
        ├── shader-avatar-pwa-v1.0.0.zip
        └── shader-avatar-extension-v1.0.0.zip
```

---

## 4. Three-Tier Client-Side Distribution Strategy

Because browser security models prevent a plain webpage from registering an OS-level webcam device directly, packaging across three tiers ensures every user has an immediate install path—whether they want zero-friction browser calls or system-wide native app support.

### Tier 1: Installable PWA & Portable Static Bundle (`dist/web-pwa/`)
**Best for:** Instant client-side install on macOS, Windows, Linux, and mobile; works offline; zero admin privileges.

- **Web App Manifest (`manifest.webmanifest`)**: Configures `display: "standalone"`, app name (`Shader Avatar`), icons, and theme color (`#0b0d12`) so users can install it directly from Chrome, Edge, Arc, or Safari (*"Install App"* / *"Add to Dock"*).
- **Offline Service Worker (`sw.js`)**: Precaches `index.html`, all `src/*.js` modules, and icons using a versioned cache key so the installed avatar launches offline with instant startup.
- **Call Aspect Ratios & Clean-Feed Pop-Out (`?clean=1`)**:
  - Adds a **16:9 (1280×720)** call-standard output option alongside the default `4:3` view.
  - Adds a **Pop-out Clean Feed** button that opens a borderless canvas-only window suitable for **OBS Virtual Camera** (works immediately with Zoom, Teams, Discord, FaceTime, Slack) or screen/window sharing.
- **Static Hosting Ready**: Dropping `dist/web-pwa/` onto GitHub Pages, Cloudflare Pages, Netlify, or Vercel provides the HTTPS secure context required for `getUserMedia` and PWA installation.
- **Local Launcher Scripts**: `launch.command` (macOS) and `launch.bat` (Windows) start a localhost HTTP server (`127.0.0.1`, which browsers treat as a secure context) and open the app automatically for offline local users.

### Tier 2: Browser Extension Virtual Avatar (`dist/extension/`)
**Best for:** Direct outgoing camera & microphone injection into **Google Meet, Discord Web, Microsoft Teams Web, Zoom Web, Slack Huddles, Gather**—with **zero OS drivers or admin privileges**.

- **Virtual Device Injection**:
  - `content-inject.js` injects `page-bridge.js` into the call page's main world at `document_start`.
  - Wraps `navigator.mediaDevices.enumerateDevices()` to append a virtual `"Shader Avatar Camera"` (`videoinput`) and optional `"Shader Avatar Mic"` (`audioinput`).
  - Wraps `navigator.mediaDevices.getUserMedia(constraints)`: when the user selects `"Shader Avatar Camera"` in Google Meet / Discord / Teams, the extension routes live frames from the user's WebGL2 shader canvas (`glcanvas.captureStream(30)`) into the call's outgoing WebRTC video track.
  - When `"Shader Avatar Mic"` is selected (or paired), routes the processed Web Audio microphone track (`MediaStreamAudioDestinationNode`) as the outgoing audio track while feeding live FFT/waveform data into the active shader.
- **Distribution**:
  - Unpacked folder in `dist/extension/` for immediate client-side sideloading (*"Load unpacked"* in Chrome/Edge/Brave).
  - Zipped archive (`dist/archives/shader-avatar-extension-vX.Y.Z.zip`) ready for Chrome Web Store / Edge Add-ons submission.

### Tier 3: Native Desktop App & System Virtual Camera (`dist/desktop/`)
**Best for:** Native desktop call clients (**Zoom Desktop, FaceTime, Discord Desktop, Teams Desktop, Slack Desktop**).

- **macOS (Apple Silicon / M4)**:
  - Uses Apple's modern **CoreMediaIO Camera Extension (`CMIOExtension`)** written in Swift (built with `xcodebuild`/`swift`, already present on this machine) combined with a lightweight macOS host app embedding `WKWebView` pointing to the bundled `dist/web-pwa/` assets.
  - Captures rendered frames into `CVPixelBuffer` / `CMSampleBuffer` and publishes them as a native system-wide camera device.
  - **Permissions Note**: Installing/activating a macOS System Extension requires Apple Developer code signing, notarization, and administrator approval (`su localadmin` on machines where the daily user is a standard account).
- **Cross-Platform Immediate Alternative (No Admin/Signing Needed)**:
  - Pair **Tier 1 Clean-Feed Pop-Out** with **OBS Virtual Camera** (macOS/Windows/Linux) or `v4l2loopback` (Linux) for immediate native-app support before native signing is set up.

---

## 5. Application Enhancements Required for Avatar Distribution

Before generating the final distribution bundle, add four focused, well-tested modules to `src/`:

### 5.1 Outgoing Avatar MediaStream Engine (`src/avatar-stream.js`)
Bridges the rendered WebGL2 canvas and microphone into an outgoing call-ready `MediaStream`:
- **Outgoing Video**: Wraps `canvas.captureStream(fps)` (configurable `30` or `60` FPS, standard `1280×720` 16:9 call resolution option) and ensures rendering continues smoothly even when the tab/window is backgrounded (using a fallback timer or Web Worker tick when `requestAnimationFrame` is throttled during calls!).
- **Outgoing Microphone Pipeline**:
  - Connects the live microphone `MediaStreamAudioSourceNode` through an optional lightweight Web Audio chain:
    - **Passthrough** (untouched clean mic audio for calls, still driving the shader `AnalyserNode`), OR
    - **Studio Voice** (subtle high-pass filter at 80 Hz + gentle dynamics compressor + optional noise gate), OR
    - **Muted / Privacy Hold** (silences outgoing track while Voice Orb dims to standby).
  - Outputs to a `MediaStreamAudioDestinationNode` and combines `[videoTrack, audioTrack]` into a single outgoing `MediaStream`.
- **Self-View & Test Recording**: Optional local preview / 5-second avatar test clip (`MediaRecorder`) so users can check how they look and sound before joining a call.

### 5.2 Portable Avatar Profile Manager (`src/avatar-profile.js`)
Lets users persist and carry their exact avatar identity anywhere:
- Schema-versioned JSON profile (`version: 1`) capturing:
  - Active shader (`mandelbulb`, `techno`, `horizon`, `singularity`, `voice`) and per-shader parameters/palettes.
  - Camera layer settings (`blendMode`, `opacity`, `mirror`, `blur`, per-shader camera toggles).
  - Audio settings (`gain`, `reactivity`, per-shader sound toggles, outgoing mic mode).
  - Accessibility preferences (`reducedMotion`, `singleKeyShortcuts`).
- Auto-saves to `localStorage` and provides **Export Avatar (`.json`)** / **Import Avatar** buttons plus shareable URL hash state.

### 5.3 Call-Ready UI Mode (`index.html`)
- **Output Aspect / Resolution Selector**: `4:3 (800×600)` or `16:9 Call HD (1280×720)` so outgoing video fills Zoom/Meet/Teams frames cleanly with no black bars.
- **Clean-Feed / Avatar Pop-Out Mode (`?clean=1`)**: Renders only `#glcanvas` filling `100vw × 100vh` (keeping active profile, mic, and camera settings) for seamless OBS Virtual Camera or window-capture workflows.
- **Background Tab Keep-Alive**: Prevents `requestAnimationFrame` throttling from freezing the outgoing avatar video when the user switches focus to their call window.

### 5.4 Reproducible Packaging Script (`scripts/package-dist.js`)
A pure Deno script (`deno run --allow-read --allow-write scripts/package-dist.js`) that:
1. Runs the full test suite (`deno test --allow-read`) and type check (`deno check src/*.js`) as a pre-package gate.
2. Cleans and recreates `dist/`.
3. Copies only production assets into `dist/web-pwa/` and `dist/extension/` (strictly excluding `tests/`, `.git/`, `.DS_Store`, and dev docs).
4. Generates `manifest.webmanifest`, `sw.js` (with cache-busting build version), extension `manifest.json`, launcher scripts, and `INSTALL.md`.
5. Computes SHA-256 checksums for every packaged file and writes `dist/manifest.json`.
6. Produces versioned `.zip` distribution archives in `dist/archives/`.

---

## 6. Phased Implementation Roadmap

### Phase 1: Avatar Core & Portable State
- [ ] Implement `src/avatar-profile.js` (versioned schema, `localStorage` auto-save, JSON export/import).
- [ ] Implement `src/avatar-stream.js` (`captureStream`, outgoing Web Audio mic chain with clean passthrough / studio voice / mute, background render keep-alive).
- [ ] Add `16:9 Call HD` aspect option, `?clean=1` clean-feed mode, and Export/Import Avatar controls to `index.html` (maintaining full WCAG 2.2 AA compliance).
- [ ] Write unit tests in `tests/avatar-profile.test.js` and `tests/avatar-stream.test.js`.

### Phase 2: Tier 1 — Installable PWA & Packaging Pipeline (`dist/web-pwa/`)
- [ ] Create app icons (`icon-192.png`, `icon-512.png`, `icon-maskable.svg`), `manifest.webmanifest`, and offline `sw.js`.
- [ ] Build `scripts/package-dist.js` in Deno to generate `dist/web-pwa/`, `dist/manifest.json` (SHA-256 checksums), `launch.command`, `launch.bat`, `INSTALL.md`, and `dist/archives/shader-avatar-pwa-v1.0.0.zip`.
- [ ] Add `tests/dist-package.test.js` to verify `dist/web-pwa/` integrity (no missing imports, valid JSON manifests, no dev/test leakage, WCAG checks pass on packaged HTML).

### Phase 3: Tier 2 — Browser Extension Virtual Camera/Mic (`dist/extension/`)
- [ ] Implement Manifest V3 extension files (`manifest.json`, `background.js`, `popup.html`, `content-inject.js`, `page-bridge.js`) wrapping `enumerateDevices` and `getUserMedia` to expose **"Shader Avatar Camera"** and **"Shader Avatar Mic"** on web call platforms.
- [ ] Integrate `dist/extension/` generation and zipping into `scripts/package-dist.js`.
- [ ] Add unit tests for the device-enumeration and `getUserMedia` routing bridge (`tests/extension-bridge.test.js`).

### Phase 4: Tier 3 — Native Desktop Virtual Camera Scaffold (`dist/desktop/`)
- [ ] Scaffold `dist/desktop/macos-cmio/` Swift `CMIOExtension` + `WKWebView` project template consuming `dist/web-pwa/`.
- [ ] Document code-signing, notarization, and macOS System Extension installation steps (explicitly noting administrator/`su localadmin` requirements) alongside the zero-admin OBS Virtual Camera workflow.

---

## 7. Security, Privacy & Platform Constraints

| Area | Requirement / Mitigation |
| --- | --- |
| **Secure Context** | `getUserMedia`, `getDisplayMedia`, and Service Workers require `https://` or `http://127.0.0.1` / `localhost`. `dist/web-pwa/` includes local launchers and is ready for HTTPS static hosting. |
| **Zero Cloud Data** | Content Security Policy (`default-src 'self'`) prevents external network calls; all camera/mic processing stays strictly on-device. |
| **Privacy by Default** | Camera and mic start **off**; **Blur Camera** (`u_cameraBlur`) obliterates identifying camera details into an ambient color wash when desired. |
| **Background Throttling** | Call avatars must stay live when the user focuses Zoom/Meet. `avatar-stream.js` uses a non-throttled fallback tick when `document.hidden` is true while streaming. |
| **macOS Account Permissions** | Tiers 1 & 2 build, install, and run 100% under standard user accounts (e.g., `lukegaming`) with no `sudo`. Only Tier 3's OS-level `CMIOExtension` installation requires administrator approval (`su localadmin`) and Apple Developer signing. |
| **Accessibility (WCAG 2.2 AA)** | All new controls (Clean Feed, Aspect Ratio, Profile Export/Import, Outgoing Mic mode) preserve visible labels matching accessible names, keyboard navigation, `aria-pressed` states, and `forced-colors` support. |

---

## 8. Verification Checklist Before Release

1. **Automated Suite**:
   - `deno test --allow-read` passes all existing + new profile, stream, extension-bridge, and `dist/` packaging tests.
   - `deno check src/*.js scripts/package-dist.js` reports zero type errors.
2. **Offline PWA Install Check**:
   - Serve `dist/web-pwa/` over localhost/HTTPS, verify Service Worker registration, install to Desktop/Dock, disconnect network, and confirm full offline launch.
3. **Outgoing Call Stream Check**:
   - Verify `glcanvas.captureStream(30)` delivers smooth 30 FPS frames for all 5 shaders with and without camera + **Blur Camera**, and keeps ticking when the window is unfocused.
   - Verify outgoing mic audio passes cleanly into a test WebRTC peer connection while simultaneously driving shader reactivity (e.g., **Voice Orb** silence dimming).
4. **Browser Call Integration (Tier 2)**:
   - Load `dist/extension/` unpacked in Chrome/Edge, join a test Google Meet / Discord Web call, select **"Shader Avatar Camera"**, and verify remote participants see the live shader avatar.
5. **Clean Distribution Audit**:
   - Confirm `dist/` contains zero `tests/`, `.DS_Store`, or broken relative paths, and all SHA-256 checksums in `dist/manifest.json` match.
