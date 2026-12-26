# GravatarV2

**Open-source, privacy-first audio-reactive WebGL2 avatars for browser calls.**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Chrome Web Store](https://img.shields.io/badge/Chrome_Web_Store-v1.0.2-4285F4.svg)](https://chromewebstore.google.com/detail/gravatar-v2-—-audio-react/bhkblfdaedmephdohehdgcbldjmdihak)

**GravatarV2** is an open-source (MIT) browser extension (**GravatarV2: Audio-Reactive Call Avatars**) that replaces or augments your webcam in web-based voice and video calls with real-time, audio-reactive **WebGL2 (GLSL ES 3.00)** avatars—no OS virtual camera drivers, no accounts, and no cloud servers. It ships alongside **Shader Avatar**, the companion zero-build offline Progressive Web App (PWA) and live sandbox that shares the same rendering, audio, camera, and custom-shader engine.

---

## Why GravatarV2

- **100% client-side & zero telemetry:** WebGL2 rendering, FFT/waveform analysis, camera compositing, and privacy blurring run entirely on your device. Built-in avatar modes make zero network requests.
- **Privacy by default:** Microphone and camera inputs start **off**. When the optional camera layer is enabled, hardware-enforced **Privacy Blur** runs before any shader can read webcam pixels, and turning off the camera immediately stops the hardware track.
- **No drivers or admin rights required:** Works directly in browser-based WebRTC calls across Chrome, Edge, Brave, Arc, Opera, Vivaldi, Firefox `140+`, and Safari `16.4+` / `18+`.
- **Least-privilege permissions:** Static `content_scripts` cover 13 explicit built-in call-site patterns rather than broad `https://*/*` access; unlisted HTTPS call portals are enabled strictly on demand per origin.
- **Zero external runtime dependencies:** Built on native browser ES modules, WebGL2, Web Audio, and zero-dependency Deno scripts for builds, packaging, auditing, and tests.
- **Portable & accessible:** Export/import versioned `.json` avatar profiles (never API keys), built to align with **WCAG 2.2 AA**.

---

## Avatar Modes

All four modes run inside both the **GravatarV2** browser extension and the **Shader Avatar** offline web app:

| Key | Hash | Mode | Description & Audio Reactivity | Controls |
| --- | --- | --- | --- | --- |
| `1` | `#horizon` | **Sonic Horizon** | Raymarched retro-futuristic wireframe canyon & sliced sunset (plus a **Midnight Moon** nighttime variant with a full lunar disc and starfield). Live FFT sculpts mountain ridges while the waveform glows across the horizon and solar/lunar ring. | Speed, Peaks, Palette, Sound, Camera, Reset View |
| `2` | `#singularity` | **Singularity** | Relativistic black hole with curved-spacetime gravitational lensing, warped starfield, and Doppler-beamed accretion disk. FFT maps radially across plasma filaments; waveform ripples the photon/Einstein ring. | Spin, Gravity, Palette, Sound, Camera, Reset View |
| `3` | `#voice` | **Voice Orb** | Calm, studio-lit 3D liquid glass sphere tuned for human speech (`mid` + `rms` + waveform rings) that **smoothly dims into a low-lit standby glow during silence** while live audio is recording. | Fluidity, Glow, Palette, Sound, Camera, Reset View |
| `4` | `#custom` | **Custom AI** | Describe any avatar in plain English or pick a starter chip to generate a safe WebGL2 GLSL ES 3.00 fragment shader via [`src/llm/shader-prompt.js`](./src/llm/shader-prompt.js) (see [SHADER_PROMPT.md](./SHADER_PROMPT.md)). Includes BYOK/local Ollama generation with 2-retry GPU auto-repair, **View / Edit GLSL**, **Revert**, and **Export / Import JSON**. | Description, Presets, LLM Setup, GLSL Editor, Sound, Camera, Reset View |

---

## Browser Extension (Flagship Product)

The **GravatarV2: Audio-Reactive Call Avatars** Manifest V3 extension (`extension/`) streams any of the four avatar modes directly into outgoing WebRTC video and audio calls:

- **Chrome / Edge / Brave / Arc / Opera / Vivaldi:** **Live on the [Chrome Web Store](https://chromewebstore.google.com/detail/gravatar-v2-—-audio-react/bhkblfdaedmephdohehdgcbldjmdihak)** (`v1.0.2`; initial launch December 25, 2026).
- **Firefox `140+`:** AMO-audited MV3 `.xpi` package (`v1.0.0`) built into `dist/firefox/`.
- **Safari `16.4+` / `18+`:** macOS/iOS Web Extension bundle and Xcode project generated in `dist/safari/` and `safari/`.

### Call Modes, Controls & Permissions
- **13 Built-In Call Sites + On-Demand Custom Call Sites:** Static `content_scripts` match Google Meet, Zoom Web, Slack, Microsoft Teams, Discord Web, Jitsi Meet, Gather, Webex, Whereby, `webrtc.github.io`, `localhost`, and `127.0.0.1` using `storage`, `activeTab`, and `scripting` permissions—avoiding a broad static `https://*/*` install warning. Unlisted HTTPS call portals can be enabled persistently via **Enable on `<host>`** → **Reload Tab** in the popup or managed under **Setup & Privacy → Custom Call Sites** (backed by `optional_host_permissions` and `scripting.registerContentScripts()`).
- **Two Call Modes:** **Replace Default Camera** (automatic `getUserMedia` interception) or **Virtual Device Only** (exposes *Shader Avatar Camera* and *Shader Avatar Mic* in `enumerateDevices()`).
- **Outgoing Mic Modes:** **Clean Passthrough** (preserves native WebRTC AEC), **Studio Voice** (high-pass + gentle compression), or **Mute (Standby)**, plus physical mic/camera device pickers, live input level meter, decoupled **Test Mic** / **Test Camera** buttons, and full-tab permission onboarding (`options.html#permissions`).
- **Live On / Off Switch:** Toggle between avatar output and real camera/mic passthrough mid-call without refreshing the tab.
- **True Live-Feed Pause / Freeze:** **Pause** freezes `simTime`, orbit drift, live audio reactivity, and camera texture uploads across built-in shaders, custom shaders, camera-layered avatars, and raw webcam passthrough (`Avatar Off`), while continuing deterministic WebGL2 redraws so WebRTC streams stay healthy and keeping Privacy Blur enforced while frozen. Preview badges distinguish `"FROZEN"` from `"OFF"`.
- **Full Sandbox Parity:** Per-shader **Sound** and **Camera** toggles, **24-bar FFT spectrum meter**, header **beat pulse indicator**, double-click view reset, and single-key shortcuts (`1`–`4`, `P`, `F`) with a one-click opt-out toggle.
- **Standalone Full-Tab Preview (`popup.html?standalone=1`):** Clicking **Fullscreen** or **Device / Tab** from the toolbar popup opens a full-tab preview (also linked from **Setup & Privacy → Open Full-Tab Preview**) so browser pickers and fullscreen mode do not dismiss the popup.
- **Portable Profiles:** Export or import `.json` avatar profiles (`shader-avatar-profile.json`), including optional validated custom GLSL and never API credentials.

### Custom AI Architecture & Safety
- **Fast-Lite Default Models, BYOK & Local Providers (`extension/options.html` & Web Sandbox):** Defaults every provider to a fast, retry-friendly lite model so free-tier and first-time users have headroom for refinement and repair retries:
  - **Google Gemini API (Recommended — Free Tier):** `gemini-3.5-flash-lite` default (`gemini-3.8-flash`, `gemini-4-hydrogen`, `gemini-4-neon`, `gemini-4-carbon`).
  - **OpenAI:** `gpt-6-luna` default (`gpt-5-nano`, `gpt-5-mini`, `gpt-6-sol`, `gpt-6-astra`).
  - **Anthropic Claude:** `claude-haiku-5-5` default (`claude-sonnet-5-6`, `claude-opus-5-6`).
  - **OpenAI-Compatible / Ollama / Custom Proxy:** `qwen2.5-coder` local default, plus automatic OpenRouter presets defaulting to `google/gemini-3.5-flash-lite` on `openrouter.ai` endpoints.
  - Includes a **Custom model…** override input, a `1500ms` inter-request cooldown (`MIN_LLM_REQUEST_PAUSE_MS`), in-memory-only per-session request tracking, one-click fallback switching on canonical rate-limit/quota/overload responses (`429`, `529`, `402`, or provider limit codes), and automatic migration of retired model IDs while preserving explicit and custom choices.
- **Refine → Generate → Fix Prompt Pipeline ([`src/llm/shader-prompt.js`](./src/llm/shader-prompt.js)):** Rewrites casual user descriptions into concise (`<= 800`-char) GLSL ES 3.00 art-direction briefs before code generation, keeping boilerplate lean while enforcing single-layer clean negative space, full audio reactivity, privacy-first camera compositing, `<= 3 Hz` photosensitivity safety, explicit-only proportional facial features, and front-facing non-revolving animal/mammal head masks with talking mouths. Repair retries skip Stage 1 and feed validator or GPU compiler errors back cleanly. See [SHADER_PROMPT.md](./SHADER_PROMPT.md) for full details.
- **Background Orchestration:** LLM requests run in [`extension/background.js`](./extension/background.js) with `storage.session`-backed progress (`shaderAvatarCustomGenState`) so closing and reopening the popup mid-generation preserves and promotes the result.
- **Validation, Auto-Repair & GPU Resilience:** Static GLSL ES 3.00 validation (`src/shaders/custom-shader-validator.js`) strips markdown fences, enforces a `24 KB` cap, requires `#version 300 es`, `precision`, `void main()`, `out vec4 fragColor;`, balanced delimiters, and rejects `discard;`, `#extension`, and unbounded loops (`while`, `do-while`, `for(;;)`). Candidate shaders compile in the preview canvas first with up to **2 automatic repair retries** before promoting live. Active calls hot-swap atomically via authenticated `MessageChannel` / per-document session token (`CUSTOM_SHADER_UPDATE`), keep the previous working shader on error, and fall back to **Voice Orb** on `webglcontextlost`.
- **Single-Shader-Layer Enforcement:** Clears `shaderLayerTarget.fbo` before every post-composite pass, clears both offscreen FBOs and resets custom camera orbit on `setCustomShader()` swaps, calls `gl.disable(gl.BLEND)`, deduplicates candidate promotion by `requestId`, bypasses extension interception on Shader Avatar's own sandbox pages, and filters virtual avatar devices out of sandbox pickers so shaders never stack.
- **Split Storage Security Boundary:** Compact preferences (`shaderAvatarSettings`) sync via `storage.sync` + `storage.local` (reconciled by monotonic `_updatedAt`), while compiled GLSL (`shaderAvatarCustomShader`), LLM credentials (`shaderAvatarLlmConfig`), and user-enabled custom call-site origins (`shaderAvatarCustomSites`, isolated from LLM endpoint origins) stay strictly in `storage.local`—never synced, never exported with keys, and never bundled into or exposed to `MAIN`-world `page-bridge.js`.

---

## Companion Offline Web App & Live Sandbox (`src/pwa/`)

The **Shader Avatar** companion PWA provides a zero-install way to try all four modes, test audio and camera layering locally, browse searchable extension documentation (`src/pwa/docs.html`), and host the store-ready privacy policy (`src/pwa/privacy.html`).

### Live Device Audio Sampling
The shared **Audio Input Bar** stays active across all modes:

- **Mic / Input:** Captures from your microphone, USB audio interface, or virtual loopback device (e.g., **BlackHole** on macOS for system-wide audio) with music-friendly constraints (`echoCancellation`, `noiseSuppression`, and `autoGainControl` disabled).
- **Device / Tab:** Captures audio from a browser tab or system share via `getDisplayMedia` (`systemAudio: "include"` with automatic fallback), cleaning up automatically when sharing ends.
- **Per-Shader Sound Toggle & Calibration:** Opt any mode in or out without disconnecting your stream, with **Gain** (`0.2x–3.0x`), **Reactivity** (`0.0–2.0`), an input device selector (auto-updates on `devicechange`), and a live 24-bar spectrum meter.

**GPU Audio Pipeline:** Each frame, `AnalyserNode` (`fftSize = 1024`) data is analyzed in `src/audio-analysis.js` and uploaded in-place via `gl.texSubImage2D` into a `512 × 2` WebGL2 `R8` texture (`u_audioTex`, unit `0`): row `0` (`v = 0.25`) holds the gain-scaled FFT spectrum and row `1` (`v = 0.75`) holds the time-domain waveform, alongside `u_audio` (`vec4(bass, mid, high, rms)`), `u_beatPulse`, `u_audioActive`, and `u_audioReact`.

### Optional Live Camera Layer
The shared **Camera Layer Bar** starts **off** by default and persists across all modes:

- **Camera:** Video-only webcam capture via `getUserMedia({ video: ..., audio: false })` so camera and microphone permissions stay independent, with a camera device picker, **Mirror** toggle, and **Blur Camera** privacy toggle.
- **Blur Camera (Beyond Recognition):** Combines WebGL2 mipmap generation (`gl.generateMipmap` + `LINEAR_MIPMAP_LINEAR`) with a resolution-adaptive high-LOD (`~14px` effective mip width) 2-ring wide-radius Gaussian kernel to turn the feed into an unrecognizable ambient color wash at 60 FPS.
- **Layer Blend & Shader Opacity:** Renders the active shader into an offscreen `RGBA8` target (`TEXTURE2`) and composites it over the aspect-ratio-preserving camera texture (`TEXTURE1`) inside `fs-composite`. Supports **Screen (Glow)**, **Additive**, **Luma Key**, **Normal (Alpha)**, and **Overlay** blend modes (`0%–100%` shader opacity).
- **Per-Shader Camera Toggle:** Opt any mode in or out without stopping your webcam stream. When camera is off or opted out, shaders render directly to the default framebuffer with zero compositing overhead.

### Running Locally

Because the app uses native browser ES modules (`<script type="module">`), opening `src/pwa/index.html` directly over `file://` is blocked by CORS and disables Service Workers, microphone, and camera permissions. Use `./run.sh` (which builds and serves the audited `dist/pwa/` bundle over `http://localhost:8123`):

```bash
# Build and serve the offline PWA locally on http://localhost:8123
./run.sh

# Optional: choose a different port or preview a GitHub Pages subpath
./run.sh 4173
./build-pwa.sh --serve --subpath Shader-Avatar-Manager
```

Open **http://localhost:8123/** (or jump straight to a mode via `#horizon`, `#singularity`, `#voice`, or `#custom`). Audio and camera inputs start **off**—click **Mic / Input**, **Device / Tab**, or **Camera** to grant permissions on demand. Press `Ctrl + C` to stop the server.

For full local setup, offline PWA installation, GitHub Pages HTTPS deployment, and sideloading Chrome/Firefox/Safari extensions, see [INSTALL.md](./INSTALL.md).

### Controls & Keyboard Shortcuts

| Input | Action |
| --- | --- |
| `1` – `4` | Switch between the 4 avatar modes (`#horizon`, `#singularity`, `#voice`, `#custom`) |
| `F` or **Fullscreen** button | Toggle fullscreen mode (dynamic WebGL2 viewport resize; `Esc` or `F` to exit) |
| `P` or **Pause** button | Pause / resume shader animation (live-feed freeze in the extension) |
| `ArrowLeft` / `ArrowRight` / `Home` / `End` | Navigate shader tabs when focus is inside the tablist |
| Canvas drag / focus + `Arrow` keys | Orbit, steer, or look around (`Shift + Arrow` for larger steps) |
| Mouse wheel / focus + `+` or `-` | Zoom, adjust warp speed, or adjust camera altitude |
| Double-click canvas / `R` / **Reset View** | Reset camera to default view |
| **Single-key shortcuts** checkbox | Disable single-character shortcuts (`1`–`4`, `F`, `P`) for speech recognition users |

---

## Accessibility (WCAG 2.2 AA)

Built to align with **WCAG 2.2 AA** and the [GOV.UK Service Manual assistive technology guidance](https://www.gov.uk/service-manual/technology/testing-with-assistive-technologies#which-assistive-technologies-to-test-with):

- **Screen Readers (JAWS, NVDA, VoiceOver, TalkBack):** Semantic landmarks (`<header>`, `<main>`, `<section>`, `<footer>`), skip link, WAI-ARIA `tablist`/`tab`/`tabpanel` with roving `tabindex`, `aria-pressed` toggles, dynamic slider `aria-valuetext`, `role="alert"` errors, and polite live announcements (`#audio-status`, `#sr-announce`).
- **Speech Recognition (Dragon NaturallySpeaking):** Visible labels match accessible names (WCAG 2.5.3), inactive panels are removed with native `hidden`, and single-key shortcuts can be disabled with one click (WCAG 2.1.4).
- **Magnifiers & 400% Reflow (ZoomText, SuperNova, Mobile):** Fluid `max-width: 800px` layout with `flex-wrap`, responsive `4:3` canvas resizing, relative `rem` typography, and ≥ 24×24px interactive targets.
- **High Contrast & Forced Colors:** High-contrast text (> 10:1) and control borders (≥ 3.6:1), vivid `#fde047` `:focus-visible` outlines, and full `@media (forced-colors: active)` system-color support.
- **Motion & Photosensitivity:** **Pause / Resume** control, **Reduce Motion** toggle (auto-enabled from `prefers-reduced-motion: reduce`), and calm default selection under reduced motion.

---

## Building, Testing & Development

Requires [Deno](https://deno.com/) (zero external dependencies). Generated build outputs (`extension/lib/`, `extension/page-bridge.js`, `extension/icons/`, `src/pwa/icons/`, `dist/`, `safari/`, `store/assets/`) are gitignored and not committed—run `./build.sh` once after cloning before running tests or loading `extension/` unpacked.

### Build & Packaging

```bash
# Build offline PWA and all extension targets (Chrome, Firefox, Safari)
./build.sh

# Build offline PWA bundle only (stamps SHA-256 CACHE_VERSION into dist/pwa/sw.js,
# keeping tracked src/pwa/sw.js clean, and verifies with auditPagesBundle())
./build-pwa.sh

# Build browser extensions
./build-extension.sh            # cws, firefox, and safari
./build-extension.sh extension  # unpacked extension/ only
```

Individual Deno packaging scripts:
- `deno run --allow-read --allow-write scripts/build-extension.js` — bundles `extension/page-bridge.js`, syncs `extension/lib/`, and generates icons.
- `deno run --allow-read --allow-write scripts/package-cws.js` — runs `auditExtensionForCws`, generates the `128×128` store icon (`store/assets/store-icon-128x128.png`), and outputs `dist/cws/shader-avatar-cws-v1.0.2.zip`.
- `deno run --allow-read --allow-write scripts/build-firefox.js` — runs `auditExtensionForFirefox` and outputs `dist/firefox/web-extension/` and `dist/firefox/shader-avatar-firefox-v1.0.0.xpi`.
- `deno run --allow-read --allow-write --allow-run scripts/build-safari.js` — generates `dist/safari/web-extension/` and the macOS/iOS Xcode project in `safari/Shader Avatar/` (pass `--no-xcode` to skip `xcrun safari-web-extension-converter`).

GitHub Pages deployment is automated via [`.github/workflows/deploy-pages.yml`](./.github/workflows/deploy-pages.yml) on push to `main` (or manual `workflow_dispatch`); pull requests build, audit, and test without deploying.

### Format, Lint, Type-Check & Tests

```bash
# Check or fix formatting (JS, JSON, and workflow YAML per deno.json)
./format.sh --check          # or: deno fmt --check
./format.sh                  # or: deno fmt

# Lint JavaScript source, scripts, and tests (per deno.json)
deno lint

# Run all 38 Deno unit, contract, accessibility, and packaging test suites
./test.sh                    # or: deno test --allow-read
./test.sh --check            # runs deno check before deno test

# Type-check JSDoc annotations across src/ and scripts/
deno check src/*.js src/pwa/*.js src/shaders/*.js src/llm/*.js src/extension/*.js scripts/*.js

# Inspect generated JSDoc API reference
deno doc src/audio-analysis.js src/audio-capture.js src/audio-gpu.js src/camera-capture.js src/camera-gpu.js src/custom-shader-panel.js src/pwa/pwa-register.js src/avatar-engine.js src/avatar-media-bridge.js src/avatar-settings.js src/shaders/avatar-shaders.js src/shaders/custom-shader-validator.js src/llm/shader-prompt.js src/llm/shader-llm-client.js src/extension/webext-api.js src/extension/popup-controller.js
```

### Local Git Hooks (Pre-Push)

Enable the opt-in `pre-push` hook once per clone so every push runs `deno fmt --check`, `deno lint`, `./build.sh`, `deno check`, and `./test.sh` in order—matching `.github/workflows/pr-checks.yml`:

```bash
./setup-hooks.sh             # Configure core.hooksPath=.githooks and ensure executable bit
./setup-hooks.sh --status    # Check active core.hooksPath and pre-push hook status
./setup-hooks.sh --uninstall # Unset local core.hooksPath
```

Delete-only pushes (all-zero local OIDs) skip the checks automatically.

### Documentation

- [INSTALL.md](./INSTALL.md) — Local app, offline PWA, GitHub Pages, Chrome Web Store, Firefox, and Safari setup
- [PRODUCT_VISION.md](./PRODUCT_VISION.md) — Product vision, architecture, cross-browser details, and media/UX invariants
- [SHADER_PROMPT.md](./SHADER_PROMPT.md) — Refine → Generate → Fix breakdown of [`src/llm/shader-prompt.js`](./src/llm/shader-prompt.js)
- [PUBLISHING.md](./PUBLISHING.md) — Store publishing guide (CWS, Firefox AMO, Safari, Edge)
- [store/STORE_LISTING.md](./store/STORE_LISTING.md) & [store/PRIVACY_POLICY.md](./store/PRIVACY_POLICY.md) — Listing copy and privacy policy

### Project Structure

```text
.
├── .githooks/pre-push                   # Opt-in pre-push hook matching PR quality checks
├── .github/
│   ├── ISSUE_TEMPLATE/                  # Bug report, feature request & contact config
│   ├── PULL_REQUEST_TEMPLATE.md         # Pull request checklist template
│   └── workflows/
│       ├── deploy-pages.yml             # Automated GitHub Pages build, audit, test & deploy workflow
│       └── pr-checks.yml                # macOS PR checks (fmt, lint, build, deno check, deno test)
├── deno.json                            # Shared Deno lint and formatting configuration
├── LICENSE                              # MIT License
├── CONTRIBUTING.md                      # Local setup, quality gates & contributor guide
├── CODE_OF_CONDUCT.md                   # Contributor Covenant Code of Conduct (v2.1)
├── SECURITY.md                          # Security policy & private vulnerability reporting
├── INSTALL.md                           # Step-by-step setup guide across PWA and extensions
├── PRODUCT_VISION.md                    # Product vision, architecture & engineering invariants
├── PUBLISHING.md                        # Marketplace publishing guide (CWS, AMO, Safari, Edge)
├── SHADER_PROMPT.md                     # Refine, Generate & Fix summary of src/llm/shader-prompt.js
├── build.sh / build-pwa.sh / build-extension.sh / run.sh
├── format.sh / test.sh / setup-hooks.sh
├── src/
│   ├── audio-analysis.js                # Hz-accurate band energy, RMS, smoothing, onset detection & texture packing
│   ├── audio-capture.js                 # Dependency-injected Mic/Input & Device/Tab Web Audio capture controller
│   ├── audio-gpu.js                     # WebGL2 512x2 R8 texture helpers & per-frame shader uniform builder
│   ├── camera-capture.js                # Dependency-injected optional webcam capture controller & device picker
│   ├── camera-gpu.js                    # WebGL2 camera texture, offscreen shader layer FBO & compositing helpers
│   ├── custom-shader-panel.js           # Shared Custom AI studio panel for PWA & extension popup
│   ├── avatar-audio-pipeline.js         # Outgoing WebRTC mic audio pipeline (Passthrough, Studio Voice, Mute)
│   ├── avatar-engine.js                 # Reusable WebGL2 avatar engine (hot-swap, freeze & TDR fallback)
│   ├── avatar-media-bridge.js           # navigator.mediaDevices virtual camera & mic wrapper
│   ├── avatar-settings.js               # Versioned settings schema, clamping & portable JSON export/import
│   ├── pwa/                             # Offline PWA landing page, docs hub, privacy page, SW & UI modules
│   ├── shaders/                         # Single-source-of-truth GLSL shaders & static ES 3.00 validator
│   ├── llm/                             # Prompt refinement/system contract & BYOK/local LLM client adapters
│   └── extension/                       # MAIN-world bridge entry, popup controller & cross-browser webext API
├── extension/                           # Chrome/Edge Manifest V3 extension package
├── scripts/                             # Deno build, audit & packaging scripts (PWA, CWS, Firefox, Safari)
├── store/                               # Store listing copy, privacy policy & generated store icon (gitignored)
├── dist/                                # Generated release outputs (pwa/, cws/, firefox/, safari/; gitignored)
├── safari/                              # Generated macOS & iOS Safari Web Extension Xcode project (gitignored)
└── tests/                               # 38 Deno unit, contract, accessibility & packaging test suites
```

---

## Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](./CONTRIBUTING.md) for setup, quality gates, and project guidelines, and follow our [Code of Conduct](./CODE_OF_CONDUCT.md).

## Security

To report a security vulnerability privately, see [SECURITY.md](./SECURITY.md) rather than opening a public issue.

## License

This project is open source under the [MIT License](./LICENSE) — Copyright (c) 2026 Shader Avatar Contributors.
