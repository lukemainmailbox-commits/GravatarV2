# Shader Avatar — Product Vision & Engineering Reference

Consolidated product vision, architecture, three-tier distribution roadmap, cross-browser compatibility reference, and durable media/UX engineering invariants for the WebGL2 audio-reactive shader suite and **Shader Avatar** browser extensions.

---

## 1. Product Vision & Core Principles

Turn the project's real-time **WebGL2 (GLSL ES 3.00)** fragment shaders into a **portable, 100% client-side, privacy-first visual presence** that works both as a standalone web visualizer and as a personal audio-reactive video/audio avatar in browser-based calls—including **Google Meet, Zoom Web, Microsoft Teams Web, Discord Web, Slack Huddles, Jitsi Meet, Gather**, and any standard WebRTC web app—without installing OS-level virtual camera drivers or uploading media to external servers.

### Core Principles
- **100% Client-Side Media Processing**: All WebGL2 rendering, FFT/waveform analysis, camera compositing, and privacy blurring execute locally on the user's GPU and CPU. No video, audio, or telemetry leaves the device.
- **Privacy by Default**: Microphone and camera inputs start **off** by default. When the optional camera layer is enabled, **Privacy Blur** is enabled by default and enforced in hardware (`CAMERA_PREP_FRAGMENT_SHADER` -> `TEXTURE3`) before any custom or built-in shader can sample camera pixels. Disabling the camera or ending a call immediately stops the underlying hardware `MediaStreamTrack`.
- **Zero-Telemetry & Least Privilege**: Extension manifests request only `"storage"` upfront, with `optional_host_permissions` requested on-demand strictly for optional user-configured LLM endpoints.
- **Zero External Runtime Dependencies**: Built on native browser ES modules, WebGL2, Web Audio, and zero-dependency **Deno** scripts for bundling, auditing, packaging, and testing (no Node.js/npm required for core builds).
- **Portable Avatar Identity**: Versioned JSON settings (`version: 1`) persist across tabs/devices and export/import as `.json` profiles (including optional validated custom GLSL, never API credentials).
- **Accessible by Design (WCAG 2.2 AA)**: Semantic landmarks, WAI-ARIA `tablist`/`tab`/`tabpanel` with roving `tabindex`, matching visible labels and accessible names, dynamic `aria-valuetext`, high-contrast `#fde047` focus outlines, `@media (forced-colors: active)` support, `Reduce Motion`, and toggleable single-key shortcuts.
- **User-Space macOS Workflows**: Development, Deno tests, extension builds, CWS/Firefox packaging, and unsigned Safari `xcodebuild` (`CODE_SIGNING_ALLOWED=NO`) all run under standard non-admin accounts (e.g., `lukegaming`) without `sudo`. Elevated privileges (`su localadmin`) are only required for OS-level `/Applications` installs or signed Tier 3 `CMIOExtension` system-extension activation.

---

## 2. Product Surface (Current State)

### Standalone Web App & Offline PWA (`index.html`)
A zero-build, browser-native suite of **3 interactive WebGL2 (GLSL ES 3.00) shaders** served over `http://localhost` (or HTTPS) with shared live audio, optional camera layers, and full offline PWA installation:

| Key | Hash | Shader | Description & Audio Reactivity |
| --- | --- | --- | --- |
| `1` | `#horizon` | **Sonic Horizon** | Raymarched retro-futuristic wireframe canyon & sliced sunset (plus **Midnight Moon** variant). Live FFT sculpts mountain ridges; waveform ripples the horizon and solar/lunar ring. |
| `2` | `#singularity` | **Singularity** | Relativistic black hole with gravitational lensing, warped starfield, and Doppler-beamed accretion disk. FFT maps radially across plasma filaments; waveform ripples the photon/Einstein ring. |
| `3` | `#voice` | **Voice Orb** | Calm, studio-lit 3D liquid glass sphere tuned for human speech (`mid` + `rms` + waveform rings) that smoothly dims into a low-lit standby glow during silence while live audio is recording. |

- **Audio Input Bar**: Captures **Mic / Input** (raw music-friendly constraints with AEC/NS/AGC disabled) or **Device / Tab** (`getDisplayMedia`), with Gain (`0.2x–3.0x`), Reactivity (`0.0–2.0`), device picker, 24-bar spectrum meter, and per-shader **Sound** toggles.
- **Camera Layer Bar**: Optional video-only webcam capture (`audio: false`), **Mirror**, **Blur Camera** (mipmap + wide-radius 2-ring Gaussian wash), 5 blend modes (**Screen**, **Additive**, **Luma Key**, **Normal**, **Overlay**), `0%–100%` shader opacity, and per-shader **Camera** toggles.
- **Offline PWA (`manifest.webmanifest`, `sw.js`, `src/pwa-register.js`)**: Subpath-safe `./` URLs, `display: "standalone"`, shader shortcuts (`#horizon`, `#singularity`, `#voice`) with live `hashchange` routing, SHA-256 versioned cache-first Service Worker, header **Offline / Offline ready** pill, **Install App**, and **Reload to update** controls, `viewport-fit=cover` safe-area layout, committed `icons/*.png` (`any`, `maskable`, Apple Touch), and self-contained `dist/pwa/` staging via `./build-pwa.sh` / `./run.sh --pwa`.

### Personal Video-Call Browser Extension (`extension/`)
Manifest V3 extensions inject **3 avatar modes** directly into outgoing browser WebRTC streams:
- **Voice Orb**: Speech-reactive liquid glass sphere with silence dimming and 4 studio palettes.
- **Singularity**: Lensed black hole with FFT accretion filaments, waveform photon ring, and 4 cosmic palettes.
- **Custom AI (LLM-Generated GLSL)**: Users describe any avatar in natural language (up to 500 chars) or select a starter chip in the popup's **Custom** tab.
  - **BYOK & Local Providers (`extension/options.html`)**: Supports **Google Gemini API** (default `gemini-3.5-flash-lite`, auto-migrating legacy `gemini-2.5-flash`), **OpenAI**, **Anthropic Claude**, and **OpenAI-Compatible / Ollama / Custom Proxy** endpoints via on-demand `optional_host_permissions`.
  - **Background Orchestration**: LLM requests execute in `extension/background.js` with `storage.session`-backed progress (`shaderAvatarCustomGenState`) so closing and reopening the popup preserves and promotes the result.
  - **Validation, Auto-Repair & GPU Safety**: Static GLSL ES 3.00 validator (`src/shaders/custom-shader-validator.js`) strips markdown fences, enforces a 24 KB cap, requires `#version 300 es`, `precision`, `void main()`, `out vec4 fragColor;`, balanced delimiters, and rejects `#extension` and unbounded loops (`while`, `do-while`, `for(;;)`). Candidate shaders compile in the popup preview canvas before going live, with up to **2 automatic repair retries** sending `gl.getShaderInfoLog()` back to the LLM. Active calls hot-swap atomically (`CUSTOM_SHADER_UPDATE`), retain the previous working shader on error, and fall back to **Voice Orb** on `webglcontextlost`.
  - **Manual Editing**: Includes a collapsible **View / Edit GLSL** panel, `Cancel`, and `Revert`.
  - **Hardware-Enforced Camera Blur & Opacity Contract for Custom Shaders**: Shaders declaring `u_cameraTex` receive a pre-normalized, aspect-cropped, mirrored, and privacy-blurred camera feed from `CAMERA_PREP_FRAGMENT_SHADER` (`TEXTURE3`), skipping redundant post-compositing while keeping un-blurred pixels inaccessible whenever `settings.camera.blur` is enabled. `src/llm/shader-prompt.js` enforces the `u_cameraTex` / `u_cameraOpacity` compositing contract (`0.0` reveals unobstructed camera, higher values keep the user visible through open framing or translucency, and already-sRGB `u_cameraTex` is never double-gamma-encoded).

### Call & Profile Controls
- **Call Modes**: **Replace Default Camera** (automatic `getUserMedia` interception) or **Virtual Device Only** (exposes *Shader Avatar Camera* and *Shader Avatar Mic* in `enumerateDevices()`).
- **Outgoing Mic Modes**: **Clean Passthrough**, **Studio Voice** (high-pass + gentle compression), or **Mute (Standby)**.
- **Live Output Tuning**: Resolution (`720p` / `480p` / `360p`), FPS (`24` / `30` / `60`), Reduce Motion, mic/camera device pickers, live input level meter, decoupled **Test Mic** / **Test Camera** preview buttons, full-tab permission onboarding (`options.html#permissions`), and `.json` export/import.

---

## 3. Three-Tier Client-Side Distribution Strategy & Roadmap

```mermaid
flowchart LR
  subgraph Core["Shared WebGL2 & Web Audio Core (src/)"]
    SH["shaders/avatar-shaders.js\n(Voice Orb, Singularity, Custom, Composite)"]
    ENG["avatar-engine.js\n(WebGL2 + captureStream + Keep-Alive)"]
    AUD["avatar-audio-pipeline.js\n(AnalyserNode + passthrough/studio/mute)"]
    BRG["avatar-media-bridge.js\n(mediaDevices Virtual Camera & Mic)"]
    API["extension/webext-api.js\n(browser.* / chrome.* + Storage Sync)"]
    PWA_SW["pwa-register.js + sw.js\n(Cache-First Offline Shell)"]
  end

  subgraph Targets["Client-Side Distribution Tiers"]
    PWA["Tier 1: Offline PWA (Shipped)\n& Clean Feed (Planned)\n(dist/pwa/)"]
    CWS["Tier 2a: Chrome Web Store (MV3)\n(extension/ -> dist/cws/)"]
    FF["Tier 2b: Firefox 140+ (MV3)\n(dist/firefox/ -> .xpi)"]
    SAF["Tier 2c: Safari 16.4+/18+ (MV3)\n(dist/safari/ -> Xcode App)"]
    DESK["Tier 3: Native Desktop Virtual Cam\n(macOS CMIOExtension — Planned)"]
  end

  SH --> PWA
  PWA_SW --> PWA
  SH --> ENG
  ENG --> BRG
  AUD --> BRG
  BRG --> CWS
  BRG --> FF
  BRG --> SAF
  API --> CWS
  API --> FF
  API --> SAF
  PWA -.->|"OBS / WKWebView"| DESK
```

### Tier 1 — Installable Offline PWA & Clean-Feed Web App *(Offline PWA Shipped; Clean Feed Planned)*
- **Best for**: Zero-admin install on macOS, Windows, Linux, and mobile; offline launch; screen-share or OBS Virtual Camera capture.
- **Shipped (Offline PWA)**: W3C `manifest.webmanifest`, SHA-256 versioned cache-first Service Worker (`sw.js`), committed `any` + `maskable` + Apple Touch PNG icons (`icons/`), `src/pwa-register.js` + header install/update/offline UI, `hashchange` shader shortcut routing, subpath-safe relative URLs, `scripts/build-pwa.js` (`auditPwa` + `dist/pwa/` staging), `./build-pwa.sh`, and `./run.sh --pwa` (per [`.agents/plans/offline-pwa.plan.md`](./.agents/plans/offline-pwa.plan.md)).
- **Planned Enhancements**: `16:9` Call HD resolution option, `?clean=1` borderless clean-feed pop-out window (for OBS Virtual Camera or `v4l2loopback` desktop capture), optional persisted control settings, and public HTTPS static hosting (e.g., GitHub Pages).

### Tier 2 — Cross-Browser Manifest V3 Virtual Avatar Extensions *(Shipped)*
- **Best for**: Direct outgoing camera and microphone injection into browser-based video calls with zero OS drivers or admin privileges.
- **Targets**: Chrome/Edge/Brave/Arc (`extension/` -> `dist/cws/`), Firefox `140+` (`dist/firefox/` + AMO-audited `.xpi`), and Safari `16.4+`/`18+` (`dist/safari/` -> `safari/Shader Avatar/` Xcode project).

### Tier 3 — Native Desktop Virtual Camera *(Planned)*
- **Best for**: Native desktop call clients (**Zoom Desktop, FaceTime, Discord Desktop, Teams Desktop, Slack Desktop**).
- **Approach**: macOS **CoreMediaIO Camera Extension (`CMIOExtension`)** written in Swift paired with a lightweight `WKWebView` host app embedding the web app bundle.
- **Permissions & Alternative**: Activating a macOS `CMIOExtension` requires Apple Developer code signing, notarization, and administrator approval (`su localadmin` on standard accounts). Until signing is set up, Tier 1 clean-feed capture with **OBS Virtual Camera** (macOS/Windows/Linux) provides an immediate zero-admin alternative.

---

## 4. Core Architecture & Module Map

### Shared `src/` Modules
| Module | Role |
| --- | --- |
| `src/shaders/avatar-shaders.js` | Single source of truth for `VERTEX_SHADER`, `VOICE_ORB_FRAGMENT_SHADER`, `SINGULARITY_FRAGMENT_SHADER`, `DEFAULT_CUSTOM_FRAGMENT_SHADER`, `CAMERA_PREP_FRAGMENT_SHADER`, `COMPOSITE_FRAGMENT_SHADER`, camera defaults, and palette/parameter metadata. |
| `src/shaders/custom-shader-validator.js` | GLSL ES 3.00 fence extraction, size cap (`24 KB`), uniform allowlist (`CUSTOM_SHADER_UNIFORMS`), contract checks, balanced delimiter verification, and `#extension` / unbounded-loop guardrails. |
| `src/avatar-settings.js` | Versioned (`version: 1`) settings schema, clamping/sanitization (including optional `camera.deviceId` / `audio.deviceId` and `custom` prompt metadata), nested merge, resolution helpers, and JSON export/import. |
| `src/audio-analysis.js` | Canonical `ANALYSER_CONFIG`, Hz-accurate band energy (`bass`, `mid`, `high`, `rms`), smoothing, adaptive onset detection, and `512×2` `R8` texture packing. |
| `src/audio-capture.js` | Dependency-injected Mic/Input and Device/Tab Web Audio capture controller for standalone app and popup preview. |
| `src/audio-gpu.js` | WebGL2 `512×2` `R8` audio texture (`TEXTURE0`) helpers and per-frame uniform builder. |
| `src/camera-capture.js` | Dependency-injected optional webcam capture controller and device picker. |
| `src/camera-gpu.js` | WebGL2 camera texture (`TEXTURE1`), offscreen shader layer FBO (`TEXTURE2`) / camera prep FBO (`TEXTURE3`), and compositing state builder. |
| `src/pwa-register.js` | Dependency-injected PWA controller (`createPwaController`) managing `./sw.js` registration, standalone detection, `beforeinstallprompt` / `appinstalled`, waiting update `SKIP_WAITING` + single-reload latch, and `online` / `offline` status. |
| `src/avatar-audio-pipeline.js` | Outgoing WebRTC mic graph supporting `passthrough`, `studio`, and `mute`, non-destructive `setBypass()`, lazy `AudioContext`, and `mutedByExtension` ownership tracking. |
| `src/avatar-engine.js` | Reusable WebGL2 engine compiling built-in, custom, camera-prep, and composite programs; atomic custom shader hot-swap; `enabled === false` raw camera passthrough; `webglcontextlost` fallback; hybrid `rAF` + background `setInterval` keep-alive; and `captureStream()`. |
| `src/avatar-media-bridge.js` | Dependency-injected `navigator.mediaDevices` bridge (`enumerateDevices` + `getUserMedia`) with virtual devices, hybrid persistent switchable sessions, shared physical camera & audio bus, recursive constraint sanitization, and `devicechange` dispatch. |
| `src/llm/shader-prompt.js` | GLSL ES 3.00 system prompt (WebRTC framing/tile safety, voice Hz semantics, mandatory `u_cameraTex` / `u_cameraOpacity` non-occluding camera compositing with single-gamma sRGB guidance, performance budget, prompt-injection framing), starter prompt chips, and repair prompt templates. |
| `src/llm/shader-llm-client.js` | BYOK/local LLM provider adapters (Gemini, OpenAI, Anthropic, OpenAI-compatible/Ollama/Proxy) with timeout, `AbortController` cancellation, and normalized error handling. |
| `src/extension/webext-api.js` | Cross-browser `browser.*` / `chrome.*` adapter, `_updatedAt` storage reconciliation, local-only key/GLSL helpers, synchronous host-permission helpers, accurate multi-frame tab status, and WCAG AA toolbar badge updates. |
| `src/extension/page-bridge-entry.js` | `MAIN`-world bootstrapper bundled into `extension/page-bridge.js` (IIFE, never bundles `src/llm/*` or `src/audio-capture.js`). |
| `src/extension/popup-controller.js` | Extension popup state, live preview, optimistic debounced slider updates, device pickers, level meter, Custom AI loop, inline two-step reset confirmation, and profile actions. |

### Dual-World MV3 Injection & Authenticated Messaging
- Strict Content Security Policies on Google Meet, Microsoft Teams, and similar apps block inline `<script>` tags and racing ES module loads.
- `page-bridge.js` runs as a self-contained classic IIFE in `"world": "MAIN"` at `"run_at": "document_start"` (`"all_frames": true`) so `navigator.mediaDevices` is wrapped before call frameworks cache references.
- `content-script.js` runs in `"world": "ISOLATED"` at `"document_start"`, relaying settings and status over an authenticated `MessageChannel` / per-document session token so untrusted call-page scripts cannot spoof `SETTINGS_UPDATE` messages.
- `content-script.js` deduplicates identical `_updatedAt` echoes emitted by dual `storage.local` + `storage.sync` writes while keeping `{ force: true }` delivery for late `SETTINGS_REQUEST` hydrations.

### Split Storage & Security Boundary
- **`shaderAvatarSettings`** (`storage.sync` + `storage.local`): Compact preferences (`< 2 KB`, well under the 8,192-byte `storage.sync` per-item cap), reconciled by monotonic `_updatedAt` timestamps so a `storage.sync` quota failure never lets stale sync data shadow newer local writes.
- **`shaderAvatarCustomShader`** (`storage.local` only): Compiled custom GLSL source (capped at 24 KB), `previousGlsl` for revert, and prompt metadata. Never synced to `storage.sync`.
- **`shaderAvatarLlmConfig`** (`storage.local` only): Provider, endpoint URL, model, and API key. Never synced, never included in exported JSON profiles, and never forwarded to `content-script.js` or `MAIN`-world `page-bridge.js`.
- **`shaderAvatarCustomGenState`** (`storage.session` with `storage.local` fallback): In-flight generation state (`idle` / `generating` / `repairing` / `error`) so reopening the popup mid-request restores live progress.

### Texture Unit Allocation
- `TEXTURE0`: `audioTex` (`512×2` `R8` — row `0` at `v = 0.25` FFT spectrum; row `1` at `v = 0.75` oscilloscope waveform).
- `TEXTURE1`: `cameraTex` (raw webcam frame, or `1×1` black fallback when camera is off).
- `TEXTURE2`: `shaderLayerTarget.texture` (offscreen shader output for `fs-composite` when compositing built-in shaders or custom shaders that omit `u_cameraTex`).
- `TEXTURE3`: `cameraInputTarget.texture` (pre-normalized, aspect-cropped, mirrored, and hardware-enforced privacy-blurred feed for custom shaders declaring `u_cameraTex`, and for raw passthrough when `enabled === false`).

### Background-Tab Keep-Alive
Browsers throttle `requestAnimationFrame` to 0–1 FPS when a call tab loses focus. `AvatarEngine` pairs `rAF` pacing (while visible) with an automatic `setInterval` fallback driven by `visibilitychange` (while `document.hidden === true`) so `canvas.captureStream()` continues emitting frames in backgrounded call tabs.

### Offline PWA Shell & Caching Architecture
- **Manifest (`manifest.webmanifest`)**: Uses strictly relative `./` URLs (`id`, `start_url`, `scope`, `icons`, `shortcuts`) for root or subpath hosting (e.g., GitHub Pages), `display: "standalone"`, dark `#0b0d12` theme/background colors, and shortcuts for `#horizon`, `#singularity`, and `#voice`.
- **Service Worker (`sw.js`)**: Classic cache-first worker with deterministic 12-char SHA-256 `CACHE_VERSION` (`shaders-pwa-<hash>`). Precaches all 16 shell assets with `{ cache: "reload" }`, serves cached `./index.html` for offline navigations (`ignoreSearch: true`), deletes only prior `shaders-pwa-*` caches on activation, and waits in `waiting` on updates until explicitly promoted via `{ type: "SKIP_WAITING" }`.
- **Build & Audit (`scripts/build-pwa.js`)**: Generates `icons/*.png` (`any`, `maskable`, Apple Touch), stamps `CACHE_VERSION` into `sw.js`, runs `auditPwa()` to verify manifest fields, HTML module graph vs `PRECACHE_ASSETS`, and PNG dimensions, and stages `dist/pwa/` with SHA-256 checksums in `dist/pwa/release-manifest.json`.

---

## 5. Cross-Browser Compatibility & Distribution Targets

### Offline PWA (`dist/pwa/` — Chrome, Edge, Safari macOS/iOS, Firefox)
- **Install Flows**: Chromium browsers (Chrome, Edge, Brave, Arc) use `beforeinstallprompt` / the header **Install App** button; macOS Safari installs via **File → Add to Dock…**; iOS/iPadOS Safari installs via **Share → Add to Home Screen** (using opaque `apple-touch-icon-180.png`); Firefox supports offline launch and shortcut routing from the cached app shell.
- **Origin & Secure-Context Requirements**: Local offline install works over `http://localhost:8123` (via `./build-pwa.sh --serve` or `./run.sh --pwa`) and persists per browser profile after stopping the server as long as site data is retained. Multi-device and mobile/Safari installs require serving `dist/pwa/` over HTTPS (plain `http://` LAN IP addresses disable Service Workers and `getUserMedia`).
- **Build & Audit**: `scripts/build-pwa.js` runs `auditPwa()` (verifying manifest integrity, HTML ES-module coverage in `PRECACHE_ASSETS`, and icon dimensions) and emits `dist/pwa/` plus SHA-256 metadata in `dist/pwa/release-manifest.json`.

### Chrome / Edge / Brave / Arc
- **Manifest & Scope**: `extension/manifest.json` uses MV3 `service_worker` (`background.js`, `"type": "module"`), `"permissions": ["storage"]`, `"optional_host_permissions": ["https://*/*", "http://localhost/*", "http://127.0.0.1/*"]`, and dual-world `content_scripts` matching `https://*/*`, `http://localhost/*`, and `http://127.0.0.1/*`.
- **Packager & Audit**: `scripts/package-cws.js` rebuilds `extension/`, generates CWS-compliant PNG graphics in `store/assets/`, executes `auditExtensionForCws` against MV3 security policies, and produces `dist/cws/shader-avatar-cws-v1.0.0.zip` plus SHA-256 metadata in `dist/cws/release-manifest.json`.
- **Store Metadata**: Copy-paste listing metadata, permission justifications, and reviewer verification steps live in [`store/STORE_LISTING.md`](./store/STORE_LISTING.md) and [`store/PRIVACY_POLICY.md`](./store/PRIVACY_POLICY.md).

### Firefox (140+ MV3 & AMO)
- **Manifest Transform (`scripts/build-firefox.js`)**: Keeps `extension/manifest.json` CWS-compliant by generating a dedicated `dist/firefox/web-extension/manifest.json`:
  - Strips Chrome-only keys (`minimum_chrome_version`, `version_name`) and omits `web_accessible_resources` (prevents extension fingerprinting; unnecessary on Firefox `140+`).
  - Converts `background` to a non-persistent ES-module event page: `{ "scripts": ["background.js"], "type": "module" }`.
  - Adds `browser_specific_settings.gecko`: `id: "shader-avatar@shaderavatar.app"`, `strict_min_version: "140.0"`, and `data_collection_permissions: { "required": ["none"] }`.
  - Retains `permissions: ["storage"]`, `optional_host_permissions`, and dual-world `content_scripts`.
- **Runtime Compatibility Fixes**:
  - **Synchronous `permissions.request()`**: Click handlers in `extension/options.js` (**Save & Grant Host Access**, **Test Connection**, **Grant Call Site Access**) invoke `permissions.request()` synchronously before any `await` so Firefox does not reject with a user-input-handler error.
  - **Opt-in Call Site Access**: `extension/options.html` / `options.js` provide a **Grant Call Site Access** button requesting `https://*/*`, `http://localhost/*`, and `http://127.0.0.1/*` with browser-neutral `storage.local` / `storage.sync` copy.
  - **Inline Two-Step Reset Confirmation**: Avoids native `window.confirm()` inside action popups (which steals focus and immediately closes Firefox popups). **Reset Defaults** arms `"Confirm Reset?"` for 5 seconds and resets on the second click (keeping injected `confirmFn` overrides for tests).
  - **AMO-Clean DOM Clearing**: `populateDeviceSelect()` uses `replaceChildren()` (with `textContent = ""` fallback) instead of `.innerHTML`.
  - **`captureStream(0)` Track Guard**: `src/avatar-engine.js` verifies `typeof track.requestFrame === "function"` on zero-FPS tracks, stopping the track and falling back to `canvas.captureStream(fps)` if unavailable.
  - **Async Message Rejection Safety**: Every async `runtime.onMessage` branch in `extension/background.js` chains `.catch()` so `sendResponse({ ok: false, code: "INTERNAL", error })` always runs instead of hanging promise-based `browser.runtime.sendMessage`.
- **Build, Audit & AMO Notes**: `scripts/build-firefox.js` runs `auditExtensionForFirefox()` (blocking `eval()`, `new Function()`, `document.write()`, `.innerHTML =`, inline `<script>`, and remote assets), emits `dist/firefox/shader-avatar-firefox-v1.0.0.xpi` and `dist/firefox/release-manifest.json`. Optional maintainer check: `npx --yes web-ext lint -s dist/firefox/web-extension`. Finalize the permanent `browser_specific_settings.gecko.id` and confirm `data_collection_permissions` stance for optional BYOK prompts before the first AMO submission.

### Safari (16.4+ / 18+ & Xcode)
- **Manifest Transform (`scripts/build-safari.js`)**: Generates `dist/safari/web-extension/manifest.json` by stripping Chrome-only keys (`minimum_chrome_version`, `version_name`), adding Retina `256×256` and `512×512` PNG icons, adding `web_accessible_resources` for `page-bridge.js` on `https://*/*`, and setting `"browser_specific_settings": { "safari": { "strict_min_version": "16.4" } }`.
- **Dual-Path `MAIN`-World Injection**: Safari 18+ supports `"world": "MAIN"` natively. For Safari 16.4–17.x, `extension/content-script.js` sends `BRIDGE_PING`; if no `BRIDGE_PONG` arrives within `60ms` (and `web_accessible_resources` is declared), it injects `<script src="page-bridge.js">` and removes the tag after load. Chrome builds without `web_accessible_resources` suppress this fallback so slow SPAs never log `Denying load of chrome-extension://...` errors.
- **Unified `browser.*` / `chrome.*` Adapter**: `src/extension/webext-api.js` resolves `globalThis.browser ?? globalThis.chrome ?? null`. When `browser.storage.sync` rejects (iCloud Sync disabled or private browsing), settings fall back cleanly to `storage.local` (and `localStorage` in standalone previews).
- **WebKit Media & `AudioContext` Hardening**:
  - Hidden `<canvas>` and `<video>` elements are mounted in a connected DOM container with `playsinline` and `muted` HTML attributes so WebKit permits autoplay and does not stall frame decoding.
  - `src/avatar-audio-pipeline.js` recovers from both `"suspended"` and Safari's `"interrupted"` `AudioContext` states (e.g., Bluetooth/AirPods HFP profile switches).
- **Xcode Conversion & Distribution**: `scripts/build-safari.js` outputs `dist/safari/web-extension/`, `dist/safari/release-manifest.json`, and runs `xcrun safari-web-extension-converter` to generate `safari/Shader Avatar/` (pass `--no-xcode` to skip conversion). Unsigned local testing uses `xcodebuild ... CODE_SIGNING_ALLOWED=NO build` and Safari's **Allow Unsigned Extensions** toggle (reset on Safari quit). Mac/iOS App Store distribution requires Apple Developer Team signing, App Sandbox configuration, and notarization/archiving via Xcode Organizer.

---

## 6. Media Pipeline, Live Toggle & UX Engineering Invariants

These invariants distill the findings from the camera, sound, controls, and on/off switch engineering reviews so regressions are caught before shipping.

### Live On/Off Switch (Hybrid Persistent Switchable Track)
- **No Refresh Required in `"replace"` Mode**: `VideoSession` and `AudioSession` remain alive across `OFF -> ON`, `ON -> OFF`, and `ON -> OFF -> ON` transitions instead of tearing down tracks destructively or skipping `getUserMedia()` wrapping when off.
- **Video Passthrough (`AvatarEngine`)**: When `settings.enabled === false`, `renderFrame()` skips avatar shaders and post-compositing, rendering raw webcam frames via `programs.cameraPrep` with `u_cameraMirror = 0.0` and `u_cameraBlur = 0.0` (unmirrored, sharp for remote peers), auto-sizing to native webcam dimensions when `autoSizeCanvas` is enabled (and restoring `resolveAvatarDimensions(settings.resolution)` on re-enable), and clearing to solid dark `(0.04, 0.05, 0.07, 1.0)` when no live frame is ready.
- **Non-Destructive Audio Bypass (`AvatarAudioPipeline`)**: `setBypass(true)` never stops `inputTrack`, flattens `"studio"` DSP (gain `1.0`, bypasses `"mute"`), returns `null` from `readSamples()`, and lazily defers `AudioContext` creation when starting `OFF` in native `"passthrough"`. Internal `mutedByExtension` tracking ensures toggling **Avatar Off** only unmutes a track muted by the extension—never overriding a mute toggled inside Google Meet, Zoom, or Teams.
- **Single-Prompt Startup & Permission Errors**: Starting `OFF` with `{ audio, video }` acquires both hardware streams in one `getUserMedia` call. Switching `ON -> OFF` mid-call without prior camera permission preserves `videoSessions` (so toggling back `ON` works immediately) and surfaces an actionable `lastCameraError`.
- **`"virtual-device"` Mode & `devicechange`**: Stays strictly non-intercepting when `settings.enabled === false`, hides virtual IDs in `enumerateDevices()`, and dispatches `new Event("devicechange")` on `navigator.mediaDevices` whenever `enabled` changes so open call pickers update live.
- **Popup Feedback**: Preview canvas keeps `enabled: true` internally while showing `.is-paused` + `"PAUSED"` badge when off, and `#popup-status` reports `"Avatar off — passing through real camera/mic"` when passing through active streams.

### Camera Capture Pipeline Invariants
- **Viewport-Bound, Re-Attachable Host**: Hidden `<video>` / `<canvas>` elements mount inside a host positioned within viewport bounds (`position: fixed; left: 0; top: 0; width: 2px; height: 2px; opacity: 0.001; pointer-events: none; z-index: -1; aria-hidden: true`), never `left: -9999px`, and re-attach whenever `!hiddenHost.isConnected` (handling SPA hydration wipes).
- **Complete Constraint Sanitization & Fallback**: `extractRequestedDeviceId()` and `stripVirtualDeviceId()` sanitize `deviceId`, `groupId` (`"shader-avatar-group"`), `sourceId`, `advanced`, `mandatory`, and `optional`, validate `getVideoTracks().length > 0`, and fall back to `DEFAULT_VIDEO_CONSTRAINTS` on `OverconstrainedError` without silent `catch {}`.
- **Single Shared Physical Camera & Track Lifecycle**: Concurrent `VideoSession`s share one physical webcam stream (torn down when the last session stops or when `needsPhysicalCamera()` becomes `false`), listening for `"ended"`, `"mute"`, and `"unmute"` on hardware tracks.
- **Non-Blocking Acquisition & Toggle Race Safety**: `getUserMedia()` returns the avatar `MediaStream` immediately without blocking on `videoEl.play()`. `syncSharedCamera()` uses a `sharedCamPending` / `sharedCamDirty` loop so rapid `true -> false -> true` (or `ON -> OFF -> ON`) toggles never strand the camera in the wrong state.
- **Frame Readiness, Loop Resilience & Observability**: Binding gates on `readyState >= 2 && videoWidth > 0`. `uploadCameraTexture()` runs inside `try/catch` so transient GPU/video errors never kill `tickRaf`. Users can pick a physical `camera.deviceId`, and `AvatarBridgeStatus` exposes `cameraLayerRunning`, `videoPassthroughActive`, and `lastCameraError`.

### Sound & Audio Pipeline Invariants
- **Preserve Native Mic & WebRTC AEC**: In `"passthrough"` mode, the outgoing call track is the native `inputTrack` (preserving hardware/software WebRTC AEC and zero compressor lookahead latency), while a cloned track feeds `AnalyserNode` (with a silent sink gain node so WebKit pulls the graph without echoing audio).
- **Honest `AudioContext` Recovery**: `statechange` and one-shot `pointerdown`/`keydown` listeners recover `"suspended"` and Safari `"interrupted"` contexts. `readSamples()` returns `null` whenever `audioCtx.state !== "running"`, the track is ended/muted, or `outTrack.enabled === false` (preventing all-zero buffers from locking Voice Orb at `0.24` standby or animating while muted in the call UI).
- **Multi-Session & Clone Safety**: Tracks cloned by WebRTC lobbies (`const c = track.clone(); track.stop();`) are ref-counted so stopping the original does not kill the live call mic. Hardware `"ended"` events dispose cleanly and fail over `primaryAudioPipeline` to the next live session instead of last-writer-wins hijacking.
- **Combined Acquisition & Clean Error Paths**: Combined `{ audio, video }` requests avoid splitting permission prompts unnecessarily; `pipelineFactory()` failures stop `micStream` tracks to prevent leaked mics.
- **DSP Timing & Bundle Hygiene**: `AvatarEngine` and `index.html` pass `rawDt` (not `reducedMotion`-scaled `dt`) into `analyzer.update()`, skip `audioReader()` / texture upload and reset `analyzer` when `!settings.audio.reactive` or `samples === null`, and guard audio/upload calls inside `try/catch`. `ANALYSER_CONFIG` lives in `src/audio-analysis.js` so `extension/page-bridge.js` does not bundle unused `src/audio-capture.js`.
- **Observability**: `AvatarBridgeStatus` exposes accurate `audioReactiveRunning`, `audioContextState`, and `lastAudioError`; the popup offers a physical `audio.deviceId` selector and live input level meter.

### Popup, Storage & Controls Invariants
- **Optimistic UI & Quota-Safe Storage**: Range slider `"input"` events update local state, preview engine, and UI synchronously while trailing-debouncing `storage.sync` writes (`250ms`, flushing on `"change"` and `"pagehide"`) to stay below Chrome's `MAX_WRITE_OPERATIONS_PER_MINUTE = 120`. `_updatedAt` timestamp reconciliation guarantees newer `storage.local` writes are never shadowed by stale `storage.sync` snapshots.
- **Accurate Active-Tab Status**: `queryActiveTabStatus()` distinguishes uninjected tabs (`injected: false`) from idle/active bridges, `content-script.js` handles `GET_TAB_STATUS` asynchronously for a fresh `STATUS_UPDATE` (with short timeout fallback), active call frames are preferred across `all_frames: true`, and the popup refreshes status after patches and subscribes to `storage.onChanged`.
- **Popup-Safe Onboarding**: Actions that steal focus or fail inside transient popups—**Import JSON**, first-time mic/cam `NotAllowedError` permission prompts, BYOK LLM setup, and Firefox site-access grants—route to the full-tab `options.html` page. **Test Mic** and **Test Camera** are decoupled from live call `camera.enabled` state, and **Export JSON** defers `URL.revokeObjectURL()` for WebKit download safety.
- **Ergonomics & Polish**: Sticky preview/error visibility, `touch-action: none` on `#preview-canvas`, `pointercancel`/`lostpointercapture` + guarded `hasPointerCapture`, modifier-safe `R` shortcut (`!metaKey && !ctrlKey && !altKey`), `prefers-reduced-motion` applied only as an initial default (never overriding saved `false`), `.toFixed(2)` formatting on `step="0.05"` sliders, visually disabled dependent controls, WCAG AA toolbar badge contrast (`#0b0d12` text on `#22d3ee`), `Shader Gain` labeling clarity, and `"pagehide"` teardown clearing timers and stopping `cameraCapture`.

---

## 7. Security, Privacy, Accessibility & Verification

### Security & Privacy Compliance
- **CSP**: `script-src 'self'; object-src 'none'; base-uri 'none'` — zero `eval()`, `new Function()`, `document.write()`, inline `<script>`, or remote scripts/styles. Custom GLSL compiles strictly through WebGL2 (`gl.shaderSource` / `gl.compileShader`).
- **Optional LLM Data Flow**: Built-in Voice Orb and Singularity modes make zero network requests. Optional Custom AI mode sends only the user's text description (and compiler log on repair) directly from `background.js` to the user-configured LLM endpoint—never camera frames, microphone audio, cookies, DOM content, or call metadata.
- **Policy Docs**: [`store/PRIVACY_POLICY.md`](./store/PRIVACY_POLICY.md), `store/privacy-policy.html`, and [`store/STORE_LISTING.md`](./store/STORE_LISTING.md).

### Accessibility (WCAG 2.2 AA)
- **Screen Readers**: Semantic landmarks, skip link, WAI-ARIA `tablist`/`tab`/`tabpanel`, `aria-pressed` toggles, dynamic `aria-valuetext`, `role="alert"` errors, polite live announcements.
- **Speech Recognition**: Visible labels match accessible names (WCAG 2.5.3), inactive panels use native `hidden`, toggleable single-key shortcuts (`index.html`).
- **Magnifiers, Contrast & Motion**: Fluid reflow layout, relative `rem` units, ≥ 24×24px targets, > 10:1 primary text contrast, `#fde047` `:focus-visible` outlines, `@media (forced-colors: active)` support, Pause/Resume, and Reduce Motion.

### Build, Run & Verification Commands
```bash
# Run standalone web app locally (http://localhost:8123/)
./run.sh

# Build, audit, and serve the offline PWA bundle locally (dist/pwa/)
./run.sh --pwa            # or: ./build-pwa.sh --serve

# Build offline PWA and all extension targets
./build.sh
./build.sh pwa            # offline PWA only
./build.sh extensions     # all extension targets

# Build offline PWA bundle only (icons/, sw.js, dist/pwa/)
./build-pwa.sh

# Build browser extension targets (cws, firefox, safari)
./build-extension.sh
./build-extension.sh extension        # Unpacked Chrome/Edge/Brave/Arc (extension/)
./build-extension.sh cws              # Chrome Web Store ZIP + audit + assets (dist/cws/)
./build-extension.sh firefox --lint   # Firefox 140+ .xpi + audit (+ optional web-ext lint)
./build-extension.sh safari           # Safari bundle + Xcode project (add --no-xcode or --safari-app)

# Run Deno unit, contract, accessibility, and packaging tests (24 suites)
deno test --allow-read

# Type-check JSDoc annotations across src/
deno check src/*.js src/shaders/*.js src/llm/*.js src/extension/*.js
```

### Release Verification Checklist
1. **Automated Gates**: `deno test --allow-read` passes all 24 suites with 0 failures; `deno check` reports 0 errors; `auditPwa`, `auditExtensionForCws`, and `auditExtensionForFirefox` pass with SHA-256 checksums matching each target's `release-manifest.json`.
2. **Isolation & Bundle Hygiene**: `extension/page-bridge.js` excludes `src/llm/*` and `src/audio-capture.js`; API keys never appear in `storage.sync` or exported JSON; `dist/` outputs exclude `tests/`, `.git/`, and `.DS_Store`.
3. **Live Browser Checks (Chrome, Firefox, Safari)**:
   - Offline PWA: verify **Offline ready** precache badge, **Install App**, stopping the local server and relaunching offline, `#horizon` / `#singularity` / `#voice` shortcut navigation, and **Reload to update** after a rebuild.
   - Replace Default Camera and Virtual Device Only modes on HTTPS WebRTC call pages (plus `http://localhost`).
   - Live `ON -> OFF`, `ON -> OFF -> ON`, and `OFF -> ON` toggling without page refresh; `devicechange` updates call device pickers; external call-app mute is preserved.
   - Voice Orb silence dimming, `AudioContext` recovery after autoplay block or Safari `"interrupted"`, and background-tab keep-alive.
   - Camera Layer with Privacy Blur on (confirming blur cannot be bypassed even by custom shaders sampling `u_cameraTex`) and immediate webcam LED teardown when disabled.
   - Custom AI generation/repair surviving popup close/reopen, atomic hot-swap, and `webglcontextlost` fallback to Voice Orb.
   - Unthrottled slider drags without `storage.sync` reversion, full-tab `options.html` onboarding, and inline two-step Reset Defaults in Firefox popups.

---

## 8. Delivery History & Milestones

| Date | Commit / PR | Tier | Summary of Shipped Deliverables |
| --- | --- | --- | --- |
| 2026-12-13 | `8983703` | Tier 1 | Initial zero-build 5-shader WebGL2 showcase (`index.html`), real-time FFT/waveform GPU pipeline (`src/audio-*.js`), optional privacy-blurred camera layer (`src/camera-*.js`), and WCAG 2.2 AA accessibility tests. |
| 2026-12-14 | `123983f`, `451f761` | Tier 2a | Shared `src/shaders/avatar-shaders.js`, MV3 extension (`extension/`), `navigator.mediaDevices` bridge, `options.html`, store listing/privacy docs, and deterministic CWS packager (`scripts/package-cws.js`). |
| 2026-12-14 | `c506114` | Tier 2c | Safari Web Extension support: cross-browser `browser.*` / `chrome.*` adapter (`src/extension/webext-api.js`), Safari 16.4–17.x `BRIDGE_PING` fallback injector, and Xcode generator (`scripts/build-safari.js`). |
| 2026-12-14 | `04f37f0`, `7f33500`, `2af8198` (PR `#1`) | Tier 2 | Reliability & UX overhaul: authenticated `MessageChannel` handshake, `_updatedAt` storage reconciliation, `popup-controller.js` debounced sliders, device pickers, mic level meter, `options.html#permissions`, and `INSTALL.md`. |
| 2026-12-15–16 | `84e833f`, `29b27c2`, `4ce31f7`, `1f0d51f` (PRs `#2`–`#3`) | Tier 2 | Custom AI LLM-generated avatar shaders: `Custom` tab, BYOK/local LLM client (Gemini `gemini-3.5-flash-lite` default, OpenAI, Anthropic, Ollama/proxy), background orchestration, GLSL validator, 2-retry repair loop, **View / Edit GLSL** editor, `CAMERA_PREP_FRAGMENT_SHADER` blur, and local-only credential storage. |
| 2026-12-17 | `b49bca6` (PR `#4`) | Tier 2 | Live on/off switch & raw passthrough: hybrid persistent switchable tracks for mid-call `ON <-> OFF` toggling without refresh, unmirrored raw webcam passthrough, non-destructive mic bypass (`mutedByExtension`), `devicechange` dispatch, and popup paused badge. |
| 2026-12-19 | `6da8bae` (PR `#5`) | Tier 2 | Custom shader camera & opacity prompt: updated `src/llm/shader-prompt.js` to enforce `u_cameraTex` + `u_cameraOpacity` non-occluding camera compositing (`0.0` unobstructed camera, single-gamma sRGB handling). |
| 2026-12-19 | `fe6dd91` (PR `#6`) | Tier 2b | Firefox `140+` MV3 extension: `scripts/build-firefox.js` (manifest transform, AMO audit, `.xpi`), `./run.sh`, synchronous `permissions.request()` / **Grant Call Site Access**, inline two-step **Reset Defaults**, `captureStream(0)` guard, and async message `.catch()` hardening. |
| 2026-12-19 | `b45305f` (PR `#7`) | Tier 1 | Display site tidy-up & unified build: streamlined `index.html` from 5 shaders to the curated 3-shader suite (**Sonic Horizon**, **Singularity**, **Voice Orb**) and added unified `./build.sh`. |
| 2026-12-19 | `bc92ef4` (PR `#8`, merged in `d35621a`) | Tier 1 | Offline PWA & consolidated docs: `manifest.webmanifest`, SHA-256 versioned cache-first `sw.js`, `src/pwa-register.js` + header install/update/offline UI, `icons/*.png`, `scripts/build-pwa.js`, `./build-pwa.sh`, `./build-extension.sh`, `./run.sh --pwa`, 3 PWA test suites (24 total), and consolidated `PRODUCT_VISION.md` / `INSTALL.md`. |
