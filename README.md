# WebGL2 Audio-Reactive GLSL Shaders

A zero-build, browser-native suite of **3 interactive WebGL2 (GLSL ES 3.00) fragment shaders** (`index.html`) that installs as an **offline Progressive Web App (PWA)** and is paired with a **Manifest V3 Chrome, Firefox & Safari Video Call Avatar Extension** (`extension/`) supporting **Voice Orb**, **Singularity**, and **Custom AI (LLM-generated GLSL)** avatars, real-time device audio sampling, optional privacy-blurred camera compositing, fullscreen mode, and WCAG 2.2 AA accessibility support.

---

## Shaders Included

| Key | Hash | Shader | Description & Audio Reactivity | Controls |
| --- | --- | --- | --- | --- |
| `1` | `#horizon` | **Sonic Horizon** | Raymarched retro-futuristic wireframe canyon & sliced sunset (plus a **Midnight Moon** nighttime variant with a full lunar disc and dense starfield). Live FFT sculpts towering mountain ridges while the time-domain waveform glows across the horizon and solar/lunar ring. | Speed, Peaks, Palette, Sound, Camera, Reset View |
| `2` | `#singularity` | **Singularity** | Relativistic black hole with curved-spacetime gravitational lensing, warped starfield, and Doppler-beamed accretion disk. FFT maps radially across plasma filaments; live waveform ripples the photon/Einstein ring. | Spin, Gravity, Palette, Sound, Camera, Reset View |
| `3` | `#voice` | **Voice Orb** | Calm, studio-lit 3D liquid glass sphere tuned for voice calls & podcasts. Emphasizes human speech frequencies (`mid` + `rms` + waveform) with concentric voice rings, and **smoothly dims into a low-lit standby glow during silence** (only while live audio is recording). | Fluidity, Glow, Palette, Sound, Camera, Reset View |

---

## Live Device Audio Sampling

The shared **Audio Input Bar** stays active across all shaders:

- **Mic / Input**: Captures from your microphone, USB audio interface, or virtual loopback device (e.g., **BlackHole** on macOS for system-wide audio) using music-friendly Web Audio constraints (`echoCancellation`, `noiseSuppression`, and `autoGainControl` disabled).
- **Device / Tab**: Captures audio directly from a browser tab or system share via `getDisplayMedia` (`systemAudio: "include"` with automatic fallback), cleaning up automatically if sharing ends.
- **Per-Shader Sound Toggle**: Every shader panel has its own **Sound** checkbox so you can opt any shader in or out without disconnecting your audio stream.
- **Calibration**: Includes **Gain** (`0.2x–3.0x`), **Reactivity** (`0.0–2.0`), an input device selector (auto-updates on `devicechange`), and a live 24-bar spectrum meter.

### GPU Audio Pipeline
Each frame, `AnalyserNode` (`fftSize = 1024`) data is analyzed in `src/audio-analysis.js` and uploaded in-place via `gl.texSubImage2D` into a `512 × 2` WebGL2 `R8` texture (`u_audioTex`, unit `0`):
- **Row 0 (`v = 0.25`)**: Gain-scaled FFT frequency spectrum.
- **Row 1 (`v = 0.75`)**: Live time-domain oscilloscope waveform.
- **Uniforms**: `u_audio` (`vec4(bass, mid, high, rms)`), `u_beatPulse` (adaptive bass onset impulse), `u_audioActive`, `u_audioReact`, and `u_audioTex`.

---

## Optional Live Camera Layer

Just like live audio input, the shared **Camera Layer Bar** is completely optional (off by default) and persists across all shaders:

- **Camera**: Captures video-only webcam input via `getUserMedia({ video: ..., audio: false })` so camera and microphone permissions remain independent, with a camera device picker (auto-updates on `devicechange`), **Mirror** toggle, and **Blur Camera** privacy toggle.
- **Blur Camera (Beyond Recognition)**: Uses WebGL2 mipmap generation (`gl.generateMipmap` + `LINEAR_MIPMAP_LINEAR`) combined with a resolution-adaptive high-LOD (`~14px` effective mip width) 2-ring wide-radius Gaussian kernel in `fs-composite` to turn the camera feed into an unrecognizable ambient color wash while keeping 60 FPS performance.
- **Layer Blend & Shader Opacity**: Renders the active shader into an offscreen WebGL2 `RGBA8` target (`TEXTURE2`) and composites it directly on top of the aspect-ratio-preserving camera texture (`TEXTURE1`) inside the WebGL2 canvas using `fs-composite`. Supports **Screen (Glow)**, **Additive**, **Luma Key**, **Normal (Alpha)**, and **Overlay** blend modes with `0%–100%` shader opacity.
- **Per-Shader Camera Toggle**: Every shader panel has its own **Camera** checkbox so you can opt any shader in or out of camera layering without stopping your webcam stream. When camera is off or opted out, shaders render directly to the default framebuffer with zero compositing overhead.

---

## Running in Your Browser

For a complete step-by-step setup guide covering local execution, offline PWA installation, test extension sideloading, and production extension installation, see [INSTALL.md](./INSTALL.md).

Because the app uses native browser ES modules (`<script type="module">`), opening `index.html` directly with `file://` will be blocked by browser CORS restrictions. Serving the folder over `http://localhost` (or `http://127.0.0.1`) also provides the **secure context** browsers require for microphone, tab audio, and webcam permissions.

### Prerequisites
- Any modern **WebGL2-capable browser** (Chrome, Edge, Firefox, or Safari).
- A local static HTTP server (such as Python 3, which is pre-installed on macOS and most Linux distributions).

### Step 1 — Start a local web server
From the repository root directory, run `./run.sh` (binds `127.0.0.1:8123` via Python 3 or `npx serve`):

```bash
./run.sh
```

Or invoke a static server directly:

```bash
# macOS / Linux (Python 3)
python3 -m http.server 8123

# Windows (Python 3)
py -m http.server 8123

# Node.js
npx --yes serve -l 8123
```

### Offline Progressive Web App (PWA)
The standalone showcase installs as a **100% offline-capable PWA** with zero external dependencies:
- **Web App Manifest (`manifest.webmanifest`)**: Configured with `display: "standalone"`, subpath-safe `./` URLs, dark `#0b0d12` theme/background colors, `any` + `maskable` + `apple-touch-icon-180` icons (`icons/`), and app shortcuts for `#horizon`, `#singularity`, and `#voice` (with live `hashchange` handling when already open).
- **Cache-First Service Worker (`sw.js`)**: Precaches all 16 app-shell assets with a deterministic SHA-256 `CACHE_VERSION`, handles offline navigations (ignoring query strings), cleans up only prior `shaders-pwa-*` caches on activation, and waits for user approval before applying updates via `SKIP_WAITING`.
- **Client Controller (`src/pwa-register.js`)**: Drives header controls—**Offline / Offline ready** badge (`#offline-badge`), **Install App** (`#install-btn`), and **Reload to update** (`#update-btn`)—with a single-reload guard and screen-reader announcements.
- **Quick Local Offline Install**: Run `./build-pwa.sh --serve` (or `./run.sh --pwa`), open `http://localhost:8123`, wait for **Offline ready**, click **Install App**, then stop the server—the installed app keeps working offline. See [INSTALL.md](./INSTALL.md) for update steps and HTTPS static hosting (`dist/pwa/`).

### Step 2 — Open the page in your browser
Navigate to:

- **http://localhost:8123/** (or **http://127.0.0.1:8123/**)

You can also open a specific shader directly via its URL hash (`#horizon`, `#singularity`, or `#voice`):

- **http://localhost:8123/#voice**

### Step 3 — Enable optional Audio & Camera
Microphone, tab/system audio, and camera inputs start **off** by default. To activate them:
1. Click **Mic / Input** (or **Device / Tab** for browser/system audio) in the Audio Input Bar, or **Camera** in the Camera Layer Bar.
2. Accept the browser's permission prompt when asked.

### Stopping & Troubleshooting
- Press `Ctrl + C` in your terminal to stop the local web server.
- **Mic or camera permission blocked:** Make sure you opened `http://localhost:8123/` or `http://127.0.0.1:8123/` rather than a raw LAN IP over plain `http://` (browsers restrict `getUserMedia` on non-localhost HTTP origins).
- **WebGL2 initialization error:** Ensure hardware acceleration is enabled in your browser settings and that your browser supports WebGL2.

---

## Controls & Keyboard Shortcuts

| Input | Action |
| --- | --- |
| `1` – `3` | Switch between the 3 shaders |
| `F` or **Fullscreen** button | Toggle fullscreen mode (dynamic WebGL2 viewport resize; `Esc` or `F` to exit) |
| `P` or **Pause** button | Pause / resume shader animation |
| `ArrowLeft` / `ArrowRight` / `Home` / `End` | Navigate shader tabs when focus is inside the tablist |
| Canvas drag / focus + `Arrow` keys | Orbit, steer, or look around (`Shift + Arrow` for larger steps) |
| Mouse wheel / focus + `+` or `-` | Zoom, adjust warp speed, or adjust camera altitude |
| Double-click canvas / `R` / **Reset View** | Reset camera to default view |
| **Single-key shortcuts** checkbox | Disable single-character shortcuts (`1`–`3`, `F`, `P`) for speech recognition users |

---

## Accessibility (WCAG 2.2 AA)

Built to align with **WCAG 2.2 AA** and the [GOV.UK Service Manual assistive technology guidance](https://www.gov.uk/service-manual/technology/testing-with-assistive-technologies#which-assistive-technologies-to-test-with):

- **Screen Readers (JAWS, NVDA, VoiceOver, TalkBack)**: Semantic landmarks (`<header>`, `<main>`, `<section>`, `<footer>`), skip link, WAI-ARIA `tablist`/`tab`/`tabpanel` with roving `tabindex`, `aria-pressed` toggles, dynamic slider `aria-valuetext`, `role="alert"` errors, and polite live announcements (`#audio-status`, `#sr-announce`).
- **Speech Recognition (Dragon NaturallySpeaking)**: Visible labels match accessible names (WCAG 2.5.3), inactive panels are removed with native `hidden`, and single-key shortcuts can be disabled with one click (WCAG 2.1.4).
- **Magnifiers & 400% Reflow (ZoomText, SuperNova, Mobile)**: Fluid `max-width: 800px` layout with `flex-wrap`, responsive `4:3` canvas resizing, relative `rem` typography, and ≥ 24×24px interactive targets.
- **High Contrast & Forced Colors**: High-contrast text (> 10:1) and control borders (≥ 3.6:1), vivid `#fde047` `:focus-visible` outlines, and full `@media (forced-colors: active)` system-color support.
- **Motion & Photosensitivity**: **Pause / Resume** control, **Reduce Motion** toggle (auto-enabled from `prefers-reduced-motion: reduce`), and calm default selection under reduced motion.

---

## Project Structure

```text
.
├── index.html                           # Standalone 3-shader WebGL2 showcase UI, CSS, PWA wiring & app logic
├── manifest.webmanifest                 # W3C Web App Manifest (standalone, icons, shader shortcuts)
├── sw.js                                # Offline Service Worker with SHA-256 cache versioning
├── icons/                               # Generated PWA PNG icons (32, 180, 192, 512, maskable)
├── run.sh                               # Local HTTP server launcher (./run.sh / ./run.sh --pwa [port])
├── build.sh                             # Top-level build orchestrator delegating to build-pwa.sh & build-extension.sh
├── build-pwa.sh                         # Generates PWA icons, stamps sw.js, audits & stages dist/pwa/ (--serve, --port)
├── build-extension.sh                   # Builds Chrome/CWS, Firefox (--lint), and Safari (--no-xcode, --safari-app) targets
├── INSTALL.md                           # Step-by-step setup for local app, offline PWA, Chrome, Firefox, and Safari
├── PRODUCT_VISION.md                    # Product vision, architecture, cross-browser & distribution guide
├── src/
│   ├── audio-analysis.js                # Hz-accurate band energy, RMS, smoothing, onset detection, texture packing
│   ├── audio-capture.js                 # Dependency-injected Mic/Input & Device/Tab Web Audio capture controller
│   ├── audio-gpu.js                     # WebGL2 512x2 R8 texture helpers & per-frame shader uniform builder
│   ├── camera-capture.js                # Dependency-injected optional webcam capture controller & device picker
│   ├── camera-gpu.js                    # WebGL2 camera texture, offscreen shader layer FBO, & compositing state builder
│   ├── pwa-register.js                  # Dependency-injected Service Worker, install prompt, & offline controller
│   ├── avatar-audio-pipeline.js         # Outgoing WebRTC mic pipeline (Passthrough, Studio Voice, Mute), setBypass(), mutedByExtension
│   ├── avatar-engine.js                 # WebGL2 avatar engine: atomic custom hot-swap, raw passthrough (enabled=false), keep-alive, TDR fallback
│   ├── avatar-media-bridge.js           # navigator.mediaDevices virtual camera & mic wrapper with shared audio bus
│   ├── avatar-settings.js               # Versioned settings schema, clamping, and portable JSON export/import
│   ├── shaders/
│   │   ├── avatar-shaders.js            # Single-source-of-truth Voice Orb, Singularity, Custom starter, CAMERA_PREP & composite GLSL
│   │   └── custom-shader-validator.js   # GLSL ES 3.00 fence extraction, contract checks, & loop/size guardrails
│   ├── llm/
│   │   ├── shader-prompt.js             # GLSL ES 3.00 system prompt, starter chips, & compile-error repair prompts
│   │   └── shader-llm-client.js         # BYOK/local LLM adapters (Gemini, OpenAI, Anthropic, Ollama/Proxy)
│   └── extension/
│       ├── page-bridge-entry.js         # MAIN-world bridge entry & authenticated MessageChannel/token handler
│       ├── popup-controller.js          # Extension popup state, live preview, Custom AI loop, & profile actions
│       └── webext-api.js                # Cross-browser storage reconciliation, local-only key/GLSL helpers, & host perms
├── extension/                           # Built Chrome/Edge Manifest V3 extension package
│   ├── manifest.json                    # MV3 manifest with storage & on-demand optional_host_permissions
│   ├── background.js                    # Service worker badge sync & LLM generation/repair orchestration
│   ├── content-script.js                # ISOLATED-world storage relay & Safari fallback injector
│   ├── page-bridge.js                   # Bundled MAIN-world IIFE (never bundles src/llm/*)
│   ├── popup.html / popup.css / popup.js
│   ├── options.html / options.js        # Permissions onboarding, active shader, BYOK LLM setup, & privacy info
│   ├── lib/                             # Synced ES modules for popup, options, and background worker
│   └── icons/                           # Generated PNG icons (16, 32, 48, 128)
├── scripts/
│   ├── build-pwa.js                     # Generates PWA icons, stamps sw.js cache hash, audits & stages dist/pwa/
│   ├── build-extension.js               # Bundles page-bridge.js, syncs extension/lib/, generates icons
│   ├── build-firefox.js                 # Builds dist/firefox/web-extension/, AMO audit, & .xpi archive
│   ├── package-cws.js                   # Runs CWS MV3 security audit, generates store assets, builds release ZIP
│   └── build-safari.js                  # Builds dist/safari/web-extension/ & Safari Xcode project
├── store/                               # Chrome Web Store listing, privacy policy (MD/HTML), & generated PNG assets
├── dist/                                # Packaged release outputs (pwa/, cws/, firefox/, safari/)
├── safari/                              # Generated macOS & iOS Safari Web Extension Xcode project
└── tests/                               # 24 Deno unit, contract, accessibility, & packaging test suites
    ├── accessibility.test.js
    ├── audio-analysis.test.js
    ├── audio-capture.test.js
    ├── audio-gpu.test.js
    ├── avatar-audio-pipeline.test.js
    ├── avatar-engine.test.js
    ├── avatar-media-bridge.test.js
    ├── avatar-settings.test.js
    ├── camera-capture.test.js
    ├── camera-gpu.test.js
    ├── content-script.test.js
    ├── custom-shader-validator.test.js
    ├── cws-package.test.js
    ├── extension-package.test.js
    ├── firefox-extension.test.js
    ├── popup-controller.test.js
    ├── pwa-package.test.js
    ├── pwa-register.test.js
    ├── pwa-service-worker.test.js
    ├── safari-extension.test.js
    ├── shader-contract.test.js
    ├── shader-llm-client.test.js
    ├── shader-prompt.test.js
    └── webext-api.test.js
```

---

## Browser Extension (Personal Video Call Avatar)

The **Voice Orb**, **Singularity**, and **Custom AI** shaders are packaged as a Chrome Web Store–ready **Manifest V3 browser extension** in [`extension/`](./extension/) (plus a **Firefox `140+` MV3 `.xpi`** in `dist/firefox/` and a macOS/iOS **Safari Web Extension** in `safari/`) so you can stream them into any browser video call (Google Meet, Zoom Web, Microsoft Teams Web, Discord Web, Slack Huddles, Jitsi) as your personal outgoing video and audio avatar.

### Avatar Modes & Call Controls
- **Three Avatar Modes**:
  - **Voice Orb**: Calm, studio-lit 3D liquid glass sphere tuned for human speech with silence dimming.
  - **Singularity**: Relativistic black hole with gravitational lensing, Doppler-beamed accretion disk, and waveform-rippled photon ring.
  - **Custom AI (LLM-Generated GLSL)**: Enter a natural-language avatar description (up to 500 chars) or pick a starter prompt chip in the popup's **Custom** tab to generate a custom WebGL2 GLSL ES 3.00 fragment shader. Includes `Generate Avatar`, `Cancel`, `Revert` to the previous shader, and a collapsible **View / Edit GLSL** code editor.
- **Call Modes**: **Replace Default Camera** (automatic `getUserMedia` interception) or **Virtual Device Only** (exposes *Shader Avatar Camera* and *Shader Avatar Mic* in `enumerateDevices()`).
- **Live On/Off Switch (No Refresh Required)**: Toggling **Avatar On / Off** mid-call in **Replace Default Camera** mode switches live between shader output and sharp, unmirrored raw webcam passthrough, bypasses mic DSP non-destructively while preserving any mute set inside the call app (`mutedByExtension`), dispatches `devicechange` so open call pickers update live, and shows a paused badge in the popup.
- **Mic Modes**: **Clean Passthrough**, **Studio Voice**, or **Mute (Standby)**, plus microphone/camera device pickers, a live test input level meter, decoupled preview **Test Mic** / **Test Camera** buttons, and full-tab permission onboarding (`options.html#permissions`).
- **Portable Profiles**: Export or import `.json` avatar profiles (including optional validated custom GLSL, never API credentials).

### Custom AI LLM Architecture & Safety
- **BYOK & Local Providers (`extension/options.html`)**: Supports **Google Gemini API** (defaults to `gemini-3.5-flash-lite` and automatically migrates legacy `gemini-2.5-flash` configs), **OpenAI**, **Anthropic Claude**, and **OpenAI-Compatible / Ollama / Custom Proxy** endpoints using on-demand `optional_host_permissions`.
- **Background Orchestration**: LLM requests run in [`extension/background.js`](./extension/background.js) with `storage.session`-backed progress (`shaderAvatarCustomGenState`) so closing and reopening the popup mid-generation preserves and promotes the result.
- **Validation, Auto-Repair & GPU Resilience**:
  - Static GLSL ES 3.00 validator (`src/shaders/custom-shader-validator.js`) extracts markdown fences, enforces size caps (24 KB), requires `#version 300 es`, `precision`, `void main()`, `out vec4 fragColor;`, balanced delimiters, and rejects `#extension` and unbounded loops (`while`, `do-while`, `for(;;)`).
  - **Preview-Before-Live Safeguard**: Candidate shaders compile in the popup preview GPU canvas first (`engine.setCustomShader`); on failure, up to **2 automatic repair retries** send `gl.getShaderInfoLog()` back to the LLM before promoting live or surfacing an error.
  - **Camera & Opacity Prompt Contract (`src/llm/shader-prompt.js`)**: Instructs generated shaders to declare and sample `u_cameraTex` with `u_cameraActive`, `u_cameraBlur`, and `u_cameraOpacity` so `0.0` reveals the unobstructed camera feed, higher values keep the user visible through open framing or translucency, and already-sRGB `u_cameraTex` is never double-gamma-encoded.
  - **Hardware-Enforced Privacy Blur**: `CAMERA_PREP_FRAGMENT_SHADER` renders a normalized, aspect-cropped, mirrored, and blurred feed into `TEXTURE3` so custom shaders sampling `u_cameraTex` cannot access un-blurred pixels when **Blur Camera** is enabled.
  - **Atomic Hot-Swap & Context-Loss Fallback**: Active video-call sessions hot-swap atomically via authenticated `MessageChannel` / per-document session token (`CUSTOM_SHADER_UPDATE`), keep the previous working shader on failure, and fall back to **Voice Orb** on `webglcontextlost`.
- **Split Storage Security Boundary**: Synced preferences (`shaderAvatarSettings`) stay compact in `storage.sync` + `storage.local` (reconciled by monotonic `_updatedAt`), while compiled GLSL (`shaderAvatarCustomShader`) and LLM credentials (`shaderAvatarLlmConfig`) stay strictly in `storage.local`—never synced, never exported with keys, and never bundled into or exposed to `MAIN`-world `page-bridge.js`.

### Build, Packaging & Docs
- **Installation & Usage Guide**: See [INSTALL.md](./INSTALL.md).
- **Product Vision, Architecture & Cross-Browser Guide**: See [PRODUCT_VISION.md](./PRODUCT_VISION.md) (distribution roadmap, Chrome/Firefox/Safari compatibility, and media/UX invariants).
- **Store Listing & Privacy Policy**: See [store/STORE_LISTING.md](./store/STORE_LISTING.md) and [store/PRIVACY_POLICY.md](./store/PRIVACY_POLICY.md).
- **Build & Audit Offline PWA Bundle**:
  ```bash
  ./build-pwa.sh          # build & audit dist/pwa/
  ./build-pwa.sh --serve  # build, audit & serve on http://localhost:8123/
  # or: deno run --allow-read --allow-write scripts/build-pwa.js
  ```
  Generates `icons/*.png`, stamps a deterministic SHA-256 `CACHE_VERSION` into `sw.js`, audits manifest/precached module coverage, and stages `dist/pwa/`.
- **Build Browser Extensions (Chrome, Firefox, Safari)**:
  ```bash
  ./build-extension.sh                     # cws, firefox, and safari
  ./build-extension.sh extension           # unpacked extension/ only (alias: chrome)
  ./build-extension.sh cws                 # Chrome Web Store ZIP + assets (dist/cws/)
  ./build-extension.sh firefox --lint      # Firefox 140+ .xpi + optional web-ext lint
  ./build-extension.sh safari --no-xcode   # Safari bundle without Xcode conversion
  ./build-extension.sh safari-app          # unsigned macOS Debug Shader Avatar.app
  ```
  Use `./build.sh` to run both `./build-pwa.sh` and `./build-extension.sh` together (accepts `pwa`, `extensions`, or individual extension targets).
- **Rebuild Extension Bundle**:
  ```bash
  deno run --allow-read --allow-write scripts/build-extension.js
  ```
- **Build & Audit Firefox `.xpi` Package**:
  ```bash
  deno run --allow-read --allow-write scripts/build-firefox.js
  ```
  Runs `auditExtensionForFirefox` and outputs `dist/firefox/web-extension/` and `dist/firefox/shader-avatar-firefox-v1.0.0.xpi`. Firefox `140+` runtime highlights include a non-persistent ES-module event page, **Grant Call Site Access** synchronous `permissions.request()` in `options.html`, and inline two-step **Reset Defaults** confirmation (no `window.confirm()` popup dismissal).
- **Package for Chrome Web Store**:
  ```bash
  deno run --allow-read --allow-write scripts/package-cws.js
  ```
  Runs `auditExtensionForCws`, generates store graphics in `store/assets/`, and outputs `dist/cws/shader-avatar-cws-v1.0.0.zip`.
- **Build Safari Web Extension & Xcode Project**:
  ```bash
  deno run --allow-read --allow-write --allow-run scripts/build-safari.js
  ```
  Generates `dist/safari/web-extension/` and the macOS/iOS Swift project in `safari/Shader Avatar/` (pass `--no-xcode` to skip `xcrun safari-web-extension-converter`).
- **Install Unpacked**: Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the `extension/` folder.

---

## Recent Milestones

Based on repository commit history:
- **Initial Showcase (`8983703`)**: Zero-build 5-shader WebGL2 showcase (`index.html`), real-time FFT/waveform GPU pipeline (`src/audio-*.js`), optional privacy-blurred camera layer (`src/camera-*.js`), and WCAG 2.2 AA accessibility suite.
- **Browser Extension & CWS Packaging (`123983f`, `451f761`)**: Shared shaders, Manifest V3 extension (`extension/`), `navigator.mediaDevices` virtual avatar bridge, `options.html`, store listing/privacy docs, and deterministic CWS packager (`scripts/package-cws.js`).
- **Safari Web Extension (`c506114`)**: Cross-browser `browser.*` / `chrome.*` adapter (`src/extension/webext-api.js`), Safari 16.4–17.x `BRIDGE_PING` fallback injector, and Xcode project generator (`scripts/build-safari.js`).
- **Reliability & UX Overhaul (`04f37f0`, `7f33500`, `2af8198`, PR `#1`)**: Authenticated `MessageChannel` + session-token handshake, monotonic `_updatedAt` storage reconciliation, `popup-controller.js` with debounced sliders, device pickers, mic level meter, `options.html#permissions`, and `INSTALL.md`.
- **Custom AI LLM-Generated Avatar Shaders (`84e833f`, `29b27c2`, `4ce31f7`, `1f0d51f`, PRs `#2`–`#3`)**: `Custom` tab, BYOK/local LLM client (Gemini `gemini-3.5-flash-lite` default, OpenAI, Anthropic, Ollama/proxy), background worker orchestration, static GLSL validator, 2-retry GPU compile-error repair loop, **View / Edit GLSL** editor, hardware-enforced `CAMERA_PREP_FRAGMENT_SHADER` blur, and split local-only credential storage.
- **Live On/Off Switch & Raw Passthrough (`b49bca6`, PR `#4`)**: Hybrid persistent switchable tracks enabling live mid-call `ON <-> OFF` switching without page refresh, unmirrored raw webcam passthrough, non-destructive mic bypass preserving call-app mute (`mutedByExtension`), `devicechange` dispatch, and popup paused feedback.
- **Custom Shader Camera & Opacity Prompt (`6da8bae`, PR `#5`)**: Updated `src/llm/shader-prompt.js` to enforce `u_cameraTex` + `u_cameraOpacity` non-occluding camera compositing (`0.0` unobstructed camera, no double-gamma on sRGB `u_cameraTex`).
- **Firefox 140+ MV3 Extension Support (`fe6dd91`, PR `#6`)**: Added `scripts/build-firefox.js` (manifest transform, AMO security audit, `.xpi` packager), `./run.sh`, synchronous `permissions.request()` / **Grant Call Site Access**, inline two-step **Reset Defaults** confirmation, `captureStream(0)` track guard, and async message `.catch()` hardening.
- **Display Site Tidy-Up & Unified Build (`b45305f`, PR `#7`)**: Streamlined `index.html` from 5 shaders to the curated 3-shader suite (**Sonic Horizon**, **Singularity**, **Voice Orb**) and added unified `./build.sh`.
- **Offline Progressive Web App & Consolidated Docs (`bc92ef4`, PR `#8`)**: Added `manifest.webmanifest`, SHA-256 versioned cache-first `sw.js`, `src/pwa-register.js` + header install/update/offline UI, `icons/*.png`, `scripts/build-pwa.js`, `./build-pwa.sh`, `./build-extension.sh`, `./run.sh --pwa`, 3 PWA test suites (24 total), and consolidated `PRODUCT_VISION.md` and `INSTALL.md`.

---

## Testing & Documentation

Requires [Deno](https://deno.com/) (zero external dependencies or build steps):

```bash
# Run the full unit and contract test suite (24 files)
deno test --allow-read

# Type-check JSDoc annotations across src/
deno check src/*.js src/shaders/*.js src/llm/*.js src/extension/*.js

# Inspect generated JSDoc API reference
deno doc src/audio-analysis.js src/audio-capture.js src/audio-gpu.js src/camera-capture.js src/camera-gpu.js src/pwa-register.js src/avatar-engine.js src/avatar-media-bridge.js src/avatar-settings.js src/shaders/avatar-shaders.js src/shaders/custom-shader-validator.js src/llm/shader-prompt.js src/llm/shader-llm-client.js src/extension/webext-api.js src/extension/popup-controller.js
```
