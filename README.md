# WebGL2 Audio-Reactive GLSL Shaders

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

A zero-build, browser-native **offline Progressive Web App (PWA)** site (`src/pwa/index.html`, `src/pwa/docs.html`, `src/pwa/privacy.html`, `src/pwa/styles/site.css`) featuring the official **Shader Avatar** landing page, **4 interactive WebGL2 (GLSL ES 3.00) fragment shader modes** (including the ported **Custom** tab and **Export / Import JSON**), searchable documentation hub, and store-ready privacy policy—paired with the **Gravatar V2** **Manifest V3 Video Call Avatar Extension** (`extension/`), now **live on the [Chrome Web Store](https://chromewebstore.google.com/detail/gravatar-v2-—-audio-react/bhkblfdaedmephdohehdgcbldjmdihak)** (published December 25, 2026) alongside Firefox and Safari builds. Supports **Voice Orb**, **Singularity**, **Sonic Horizon**, and **Custom AI (LLM-generated GLSL)** avatars powered by [`src/llm/shader-prompt.js`](./src/llm/shader-prompt.js) (refining natural-language avatar descriptions into GLSL-ready briefs for Refine → Generate → Fix; see [SHADER_PROMPT.md](./SHADER_PROMPT.md)), narrowed host permissions (13 built-in call-site patterns plus on-demand custom call sites), true live-feed pause/freeze, single-shader-layer enforcement, real-time device audio sampling, optional privacy-blurred camera compositing, fullscreen mode, and WCAG 2.2 AA accessibility support.

---

## Shaders Included

| Key | Hash | Shader | Description & Audio Reactivity | Controls |
| --- | --- | --- | --- | --- |
| `1` | `#horizon` | **Sonic Horizon** | Raymarched retro-futuristic wireframe canyon & sliced sunset (plus a **Midnight Moon** nighttime variant with a full lunar disc and dense starfield). Live FFT sculpts towering mountain ridges while the time-domain waveform glows across the horizon and solar/lunar ring. | Speed, Peaks, Palette, Sound, Camera, Reset View |
| `2` | `#singularity` | **Singularity** | Relativistic black hole with curved-spacetime gravitational lensing, warped starfield, and Doppler-beamed accretion disk. FFT maps radially across plasma filaments; live waveform ripples the photon/Einstein ring. | Spin, Gravity, Palette, Sound, Camera, Reset View |
| `3` | `#voice` | **Voice Orb** | Calm, studio-lit 3D liquid glass sphere tuned for voice calls & podcasts. Emphasizes human speech frequencies (`mid` + `rms` + waveform) with concentric voice rings, and **smoothly dims into a low-lit standby glow during silence** (only while live audio is recording). | Fluidity, Glow, Palette, Sound, Camera, Reset View |
| `4` | `#custom` | **Custom** | Ported extension Custom AI tab powered by shared `src/custom-shader-panel.js` and `createAvatarEngine()`: starter chips, natural-language-to-GLSL prompt refinement via [`src/llm/shader-prompt.js`](./src/llm/shader-prompt.js), optional session-only BYOK/Ollama generation with 2-retry GPU auto-repair, **View / Edit GLSL**, **Revert**, and portable **Export / Import JSON** (`shader-avatar-profile.json`). | Description, Presets, LLM Setup, GLSL Editor, Sound, Camera, Reset View |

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

Because the app uses native browser ES modules (`<script type="module">`), opening `src/pwa/index.html` directly with `file://` will be blocked by browser CORS restrictions. Use `./run.sh` (which builds and serves `dist/pwa/` over `http://localhost`) to provide the **secure context** browsers require for Service Workers, microphone, tab audio, and webcam permissions.

### Prerequisites
- Any modern **WebGL2-capable browser** (Chrome, Edge, Firefox, or Safari).
- A local static HTTP server (such as Python 3, which is pre-installed on macOS and most Linux distributions).

### Step 1 — Start a local web server
From the repository root directory, start a static server on port `8123`:

```bash
# macOS / Linux (Python 3)
python3 -m http.server 8123

# Windows (Python 3)
py -m http.server 8123
```

If you prefer Node.js:

```bash
npx --yes serve -l 8123
```

### Step 2 — Open the page in your browser
Navigate to:

- **http://localhost:8123/** (or **http://127.0.0.1:8123/**)

You can also open a specific shader directly via its URL hash (`#horizon`, `#singularity`, `#voice`, or `#custom`):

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
| `1` – `4` | Switch between the 4 shader modes (including Custom) |
| `F` or **Fullscreen** button | Toggle fullscreen mode (dynamic WebGL2 viewport resize; `Esc` or `F` to exit) |
| `P` or **Pause** button | Pause / resume shader animation |
| `ArrowLeft` / `ArrowRight` / `Home` / `End` | Navigate shader tabs when focus is inside the tablist |
| Canvas drag / focus + `Arrow` keys | Orbit, steer, or look around (`Shift + Arrow` for larger steps) |
| Mouse wheel / focus + `+` or `-` | Zoom, adjust warp speed, or adjust camera altitude |
| Double-click canvas / `R` / **Reset View** | Reset camera to default view |
| **Single-key shortcuts** checkbox | Disable single-character shortcuts (`1`–`4`, `F`, `P`) for speech recognition users |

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
├── .githooks/
│   └── pre-push                         # Opt-in pre-push hook matching PR quality checks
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
├── PUBLISHING.md                        # Marketplace publishing guide (CWS, Firefox AMO, Safari, Edge)
├── build.sh                             # Builds offline PWA and all extension targets
├── build-pwa.sh                         # Builds, audits & optionally serves dist/pwa/
├── build-extension.sh                   # Builds extension/, CWS ZIP, Firefox .xpi & Safari Xcode project
├── run.sh                               # Builds & serves audited offline PWA bundle (dist/pwa/)
├── format.sh                            # Wrapper around deno fmt (supports --check)
├── test.sh                              # Wrapper around deno test (supports --check)
├── setup-hooks.sh                       # Configures core.hooksPath=.githooks for pre-push checks
├── INSTALL.md                           # Step-by-step setup for local app, offline PWA, Chrome, Firefox, and Safari
├── PRODUCT_VISION.md                    # Product vision, architecture, cross-browser & distribution guide
├── SHADER_PROMPT.md                     # Refine, Generate & Fix summary of src/llm/shader-prompt.js
├── src/
│   ├── audio-analysis.js                # Hz-accurate band energy, RMS, smoothing, onset detection, texture packing
│   ├── audio-capture.js                 # Dependency-injected Mic/Input & Device/Tab Web Audio capture controller
│   ├── audio-gpu.js                     # WebGL2 512x2 R8 texture helpers & per-frame shader uniform builder
│   ├── camera-capture.js                # Dependency-injected optional webcam capture controller & device picker
│   ├── camera-gpu.js                    # WebGL2 camera texture, offscreen shader layer FBO, & compositing state builder
│   ├── custom-shader-panel.js           # Shared Custom AI studio panel for PWA & extension popup
│   ├── pwa/
│   │   ├── index.html                   # Landing page, browser install hub, live 4-shader WebGL2 sandbox (including Custom AI) & overview
│   │   ├── docs.html                    # Searchable multi-section extension documentation hub (sticky ToC)
│   │   ├── privacy.html                 # Store-ready standalone HTTPS privacy policy page (all 4 avatar modes)
│   │   ├── styles/
│   │   │   └── site.css                 # Shared WCAG 2.2 AA dark-theme stylesheet
│   │   ├── manifest.webmanifest         # W3C Web App Manifest (standalone, icons, shader & docs shortcuts)
│   │   ├── sw.js                        # Tracked Service Worker template (SHA-256 CACHE_VERSION stamped into dist/pwa/sw.js)
│   │   ├── pwa-register.js              # Dependency-injected Service Worker, install prompt, & offline controller
│   │   ├── site-config.js               # Marketplace registry, browser detection, & safe store action resolver
│   │   ├── site-ui.js                   # Shared nav active state, install card renderer, & PWA header wiring
│   │   ├── docs-search.js               # Accessible multi-term literal documentation search controller
│   │   └── icons/                       # Generated PWA PNG icons (gitignored; produced by ./build-pwa.sh)
│   ├── avatar-audio-pipeline.js         # Outgoing WebRTC mic audio pipeline (Passthrough, Studio Voice, Mute)
│   ├── avatar-engine.js                 # Reusable WebGL2 avatar engine with atomic custom shader hot-swap, freeze & TDR fallback
│   ├── avatar-media-bridge.js           # navigator.mediaDevices virtual camera & mic wrapper with shared audio bus
│   ├── avatar-settings.js               # Versioned settings schema, clamping, and portable JSON export/import
│   ├── shaders/
│   │   ├── avatar-shaders.js            # Single-source-of-truth Voice Orb, Singularity, Sonic Horizon, Custom starter & composite GLSL
│   │   └── custom-shader-validator.js   # GLSL ES 3.00 fence extraction, contract checks, discard ban & loop/size guardrails
│   ├── llm/
│   │   ├── shader-prompt.js             # Core natural-language-to-GLSL prompt refiner, system prompt contract, starter chips & repair templates
│   │   └── shader-llm-client.js         # BYOK/local LLM adapters (Gemini, OpenAI, Anthropic, Ollama/OpenRouter), pacing & usage tracking
│   └── extension/
│       ├── page-bridge-entry.js         # MAIN-world bridge entry & authenticated MessageChannel/token handler
│       ├── popup-controller.js          # Extension popup state, live preview, Custom AI loop, site activation & profile actions
│       └── webext-api.js                # Cross-browser storage reconciliation, local-only key/GLSL/site helpers, & host perms
├── extension/                           # Chrome/Edge Manifest V3 extension package
│   ├── manifest.json                    # MV3 manifest with storage/activeTab/scripting, 13 built-in call sites & optional_host_permissions
│   ├── background.js                    # Service worker badge sync, dynamic custom call-site sync & LLM orchestration
│   ├── content-script.js                # ISOLATED-world storage relay & Safari fallback injector
│   ├── page-bridge.js                   # Generated MAIN-world IIFE (gitignored; never bundles src/llm/*)
│   ├── popup.html / popup.css / popup.js
│   ├── options.html / options.js        # Permissions onboarding, custom call sites, active shader, BYOK LLM setup & privacy info
│   ├── lib/                             # Generated synced ES modules (gitignored; produced by ./build-extension.sh)
│   └── icons/                           # Generated PNG icons (gitignored; produced by ./build-extension.sh)
├── scripts/
│   ├── build-pwa.js                     # Generates PWA icons, stamps dist/pwa/sw.js cache hash, audits & stages dist/pwa/
│   ├── build-extension.js               # Bundles page-bridge.js, syncs extension/lib/, generates icons
│   ├── build-firefox.js                 # Builds dist/firefox/web-extension/, AMO audit, & .xpi archive
│   ├── package-cws.js                   # Runs CWS MV3 security audit, generates store assets, builds release ZIP
│   └── build-safari.js                  # Builds dist/safari/web-extension/ & Safari Xcode project
├── store/                               # Chrome Web Store listing, privacy policy (MD/HTML), & generated assets/ (gitignored)
├── dist/                                # Generated packaged release outputs (pwa/, cws/, firefox/, safari/; gitignored)
├── safari/                              # Generated macOS & iOS Safari Web Extension Xcode project (gitignored)
└── tests/                               # 38 Deno unit, contract, accessibility, & packaging test suites
    ├── accessibility.test.js
    ├── audio-analysis.test.js
    ├── audio-capture.test.js
    ├── audio-gpu.test.js
    ├── avatar-audio-pipeline.test.js
    ├── avatar-engine.test.js
    ├── avatar-media-bridge.test.js
    ├── avatar-settings.test.js
    ├── build-script.test.js
    ├── camera-capture.test.js
    ├── camera-gpu.test.js
    ├── code-quality-config.test.js
    ├── content-script.test.js
    ├── custom-shader-panel.test.js
    ├── custom-shader-validator.test.js
    ├── cws-package.test.js
    ├── docs-search.test.js
    ├── extension-package.test.js
    ├── firefox-extension.test.js
    ├── format-script.test.js
    ├── githooks.test.js
    ├── github-pages.test.js
    ├── open-source-docs.test.js
    ├── popup-controller.test.js
    ├── pr-checks.test.js
    ├── pwa-package.test.js
    ├── pwa-register.test.js
    ├── pwa-service-worker.test.js
    ├── run-script.test.js
    ├── safari-extension.test.js
    ├── shader-contract.test.js
    ├── shader-llm-client.test.js
    ├── shader-prompt.test.js
    ├── site-config.test.js
    ├── site-ui.test.js
    ├── src-jsdoc-contract.test.js
    ├── test-script.test.js
    └── webext-api.test.js
```

---

## Browser Extension (Personal Video Call Avatar)

The **Voice Orb**, **Singularity**, **Sonic Horizon**, and **Custom AI** shaders are packaged as a **Manifest V3 browser extension** in [`extension/`](./extension/) — **published on the Chrome Web Store on December 25, 2026** as [Gravatar V2 on the Chrome Web Store](https://chromewebstore.google.com/detail/gravatar-v2-—-audio-react/bhkblfdaedmephdohehdgcbldjmdihak) (plus a **Firefox `140+` MV3 `.xpi`** in `dist/firefox/` and a macOS/iOS **Safari Web Extension** in `safari/`) — so you can stream them into any browser video call (Google Meet, Zoom Web, Microsoft Teams Web, Discord Web, Slack Huddles, Jitsi) as your personal outgoing video and audio avatar.

### Avatar Modes & Call Controls
- **Four Avatar Modes**:
  - **Voice Orb**: Calm, studio-lit 3D liquid glass sphere tuned for human speech with silence dimming.
  - **Singularity**: Relativistic black hole with gravitational lensing, Doppler-beamed accretion disk, and waveform-rippled photon ring.
  - **Sonic Horizon**: Raymarched retro-futuristic wireframe canyon & sunset (5 palettes including **Midnight Moon (Night)**), Speed & Peaks sliders, drag steering with idle spring-back, and altitude zoom.
  - **Custom AI (LLM-Generated GLSL)**: Enter a natural-language avatar description (up to 500 chars) or pick a starter prompt chip in the popup's **Custom** tab to generate a custom WebGL2 GLSL ES 3.00 fragment shader. Includes `Generate Avatar`, `Cancel`, `Revert` to the previous shader, and a collapsible **View / Edit GLSL** code editor.
- **Display-Site Parity Controls**: Per-shader **Sound** and **Camera** toggles on all 4 shaders, **Pause / Resume** animation (distinct from **Avatar Off** raw webcam passthrough), **24-bar FFT spectrum meter** alongside the ARIA level meter, header **beat pulse indicator**, double-click view reset, and single-key shortcuts (`1`–`4`, `P`, `F`) with a one-click opt-out toggle.
- **True Live-Feed Pause / Freeze ("Dropped Connection" Mode)**: Toggling **Pause** freezes `simTime`, orbit drift, live audio reactivity, and camera texture uploads across built-in shaders, custom shaders, camera-layered avatars, and raw webcam passthrough (`Avatar Off`), while continuing deterministic WebGL2 redraws so WebRTC streams stay healthy and keeping Privacy Blur mipmaps enforced while frozen. Preview badges distinguish `"FROZEN"` from `"OFF"`, and the beat dot stops while paused.
- **Narrowed Host Permissions & Custom Call Sites**: Static `content_scripts` are restricted to **13 explicit built-in call-site patterns** (Google Meet, Zoom Web, Slack, Microsoft Teams, Discord Web, Jitsi Meet, Gather, Webex, Whereby, `webrtc.github.io`, `localhost`, and `127.0.0.1`) with `storage`, `activeTab`, and `scripting` permissions—eliminating the broad static `https://*/*` install warning. Any unlisted HTTPS call portal can be enabled persistently via one-click **Enable on `<host>`** → **Reload Tab** in the popup or managed under **Setup & Privacy → Custom Call Sites** (backed by `optional_host_permissions` and `scripting.registerContentScripts()`).
- **Standalone Full-Tab Preview (`popup.html?standalone=1`)**: Clicking **Fullscreen** or **Device / Tab** from the toolbar popup opens a full-tab preview (also linked from **Setup & Privacy → Open Full-Tab Preview**) so browser pickers and fullscreen mode do not dismiss the popup.
- **Call Modes**: **Replace Default Camera** (automatic `getUserMedia` interception) or **Virtual Device Only** (exposes *Shader Avatar Camera* and *Shader Avatar Mic* in `enumerateDevices()`).
- **Mic Modes**: **Clean Passthrough**, **Studio Voice**, or **Mute (Standby)**, plus microphone/camera device pickers, a live test input level meter, decoupled preview **Test Mic** / **Test Camera** buttons, and full-tab permission onboarding (`options.html#permissions`).
- **Portable Profiles**: Export or import `.json` avatar profiles (including optional validated custom GLSL, never API credentials).

### Custom AI LLM Architecture & Safety
- **Fast-Lite Default Models, BYOK & Local Providers (`extension/options.html` & Web Live Demo)**: Defaults every provider to a fast, retry-friendly lite model so free-tier and first-time users have headroom for refinement and repair retries: **Google Gemini API (Recommended — Free Tier)** (`gemini-3.5-flash-lite` default; `gemini-3.8-flash`, `gemini-4-hydrogen`, `gemini-4-neon`, `gemini-4-carbon`), **OpenAI** (`gpt-6-luna` default; `gpt-5-nano`, `gpt-5-mini`, `gpt-6-sol`, `gpt-6-astra`), **Anthropic Claude** (`claude-haiku-5-5` default; `claude-sonnet-5-6`, `claude-opus-5-6`), and **OpenAI-Compatible / Ollama / Custom Proxy** (`qwen2.5-coder` local default, plus automatic OpenRouter presets defaulting to `google/gemini-3.5-flash-lite` on `openrouter.ai` endpoints) via an endpoint-specific **Model** dropdown with a **Custom model…** override input. Enforces a `1500ms` inter-request cooldown (`MIN_LLM_REQUEST_PAUSE_MS`), tracks HTTP requests strictly **in memory** per session, and prompts one-click fallback switching on canonical API rate-limit/quota/overload responses (`429`, `529`, `402`, or provider limit codes). Automatically migrates retired `gemini-2.5-flash`, `gemini-2.0-flash`, `gemini-1.5-flash`, `gemini-1.5-pro`, `gpt-4o-mini`, and Claude 3.5 Sonnet IDs while preserving explicit active and custom model choices.
- **Two-Stage Pre-Generate Prompt Refinement & Token Efficiency ([`src/llm/shader-prompt.js`](./src/llm/shader-prompt.js))**: A key part of the project, [`src/llm/shader-prompt.js`](./src/llm/shader-prompt.js) takes the user's natural-language avatar description and refines it into a form better suited for GLSL avatar generation across three stages — **Refine** (`refineShaderPrompt` / `buildRefinementMessages`, rewriting raw input into a concise `<= 800`-char plain-text GLSL ES 3.00 art-direction brief, falling back gracefully to the sanitized prompt on soft content failures), **Generate** (`buildGenerationMessages` + `SHADER_SYSTEM_PROMPT`, enforcing single-layer clean negative space, full audio reactivity, privacy-first camera compositing, `<= 3 Hz` photosensitivity safety, proportional facial features only when explicitly requested, front-facing non-revolving animal/mammal head masks with talking mouths, and strict GLSL ES 3.00 GPU safety), and **Fix** (`buildRepairMessages`, feeding validator or GPU compile errors back while keeping Stage 1 skipped and all contracts intact). Prompts cut fixed boilerplate by ~50%. See [SHADER_PROMPT.md](./SHADER_PROMPT.md) for the complete stage-by-stage breakdown.
- **Background Orchestration**: LLM requests run in [`extension/background.js`](./extension/background.js) with `storage.session`-backed progress (`shaderAvatarCustomGenState`) so closing and reopening the popup mid-generation preserves and promotes the result.
- **Validation, Auto-Repair & GPU Resilience**:
  - Static GLSL ES 3.00 validator (`src/shaders/custom-shader-validator.js`) extracts markdown fences, enforces size caps (24 KB), requires `#version 300 es`, `precision`, `void main()`, `out vec4 fragColor;`, balanced delimiters, and rejects `discard;`, `#extension`, and unbounded loops (`while`, `do-while`, `for(;;)`).
  - **Preview-Before-Live Safeguard**: Candidate shaders compile in the popup preview GPU canvas first (`engine.setCustomShader`); on failure, up to **2 automatic repair retries** send `gl.getShaderInfoLog()` back to the LLM before promoting live or surfacing an error.
  - **Atomic Hot-Swap & Context-Loss Fallback**: Active video-call sessions hot-swap atomically via authenticated `MessageChannel` / per-document session token (`CUSTOM_SHADER_UPDATE`), keep the previous working shader on failure, and fall back to **Voice Orb** on `webglcontextlost`.
  - **Single-Shader-Layer Enforcement**: Clears `shaderLayerTarget.fbo` before every post-composite draw pass, clears both offscreen FBOs and resets custom camera orbit on `setCustomShader()` swaps, calls `gl.disable(gl.BLEND)`, deduplicates candidate promotion by `requestId`, bypasses extension interception on Shader Avatar's own sandbox pages (`src/pwa/index.html`), and filters virtual avatar devices out of sandbox pickers so shaders never stack.
- **Split Storage Security Boundary**: Synced preferences (`shaderAvatarSettings`) stay compact in `storage.sync` + `storage.local` (reconciled by monotonic `_updatedAt`), while compiled GLSL (`shaderAvatarCustomShader`), LLM credentials (`shaderAvatarLlmConfig`), and user-enabled custom call-site origins (`shaderAvatarCustomSites`, isolated from LLM endpoint origins) stay strictly in `storage.local`—never synced, never exported with keys, and never bundled into or exposed to `MAIN`-world `page-bridge.js`.

### Build, Packaging & Docs
- **Installation & Usage Guide**: See [INSTALL.md](./INSTALL.md).
- **Publishing Guide**: See [PUBLISHING.md](./PUBLISHING.md).
- **Product Vision, Architecture & Cross-Browser Guide**: See [PRODUCT_VISION.md](./PRODUCT_VISION.md) (distribution roadmap, Chrome/Firefox/Safari compatibility, and media/UX invariants).
- **Shader Prompt Architecture (Refine / Generate / Fix)**: See [SHADER_PROMPT.md](./SHADER_PROMPT.md) (complete breakdown of [`src/llm/shader-prompt.js`](./src/llm/shader-prompt.js)).
- **Store Listing & Privacy Policy**: See [store/STORE_LISTING.md](./store/STORE_LISTING.md) and [store/PRIVACY_POLICY.md](./store/PRIVACY_POLICY.md).
- **Build & Audit Offline PWA Bundle**:
  ```bash
  ./build-pwa.sh
  # or: deno run --allow-read --allow-write scripts/build-pwa.js
  # local GitHub Pages subpath preview:
  ./build-pwa.sh --serve --subpath Shader-Avatar-Manager
  ```
  Generates `src/pwa/icons/*.png` (gitignored), stamps a deterministic SHA-256 `CACHE_VERSION` into `dist/pwa/sw.js` (leaving the tracked `src/pwa/sw.js` template clean), audits manifest/precached module coverage and subpath-safe relative paths, stages `dist/pwa/` with `.nojekyll`, and verifies bundle integrity via `auditPagesBundle()`.
- **GitHub Pages Deployment**:
  Automated via [`.github/workflows/deploy-pages.yml`](./.github/workflows/deploy-pages.yml) on push to `main` (or manual `workflow_dispatch`); pull requests run build, audit, and PWA/shared-core tests without deploying. See [INSTALL.md](./INSTALL.md#deploying--installing-via-github-pages-https) for one-time GitHub Pages settings and HTTPS install steps.
- **Build Browser Extensions (Chrome, Firefox, Safari)**:
  ```bash
  ./build-extension.sh            # cws, firefox, and safari
  ./build-extension.sh extension  # unpacked extension/ only
  ```
  Use `./build.sh` to run both `./build-pwa.sh` and `./build-extension.sh` together.
- **Rebuild Extension Bundle**:
  ```bash
  deno run --allow-read --allow-write scripts/build-extension.js
  ```
- **Build & Audit Firefox `.xpi` Package**:
  ```bash
  deno run --allow-read --allow-write scripts/build-firefox.js
  ```
  Runs `auditExtensionForFirefox` and outputs `dist/firefox/web-extension/` and `dist/firefox/shader-avatar-firefox-v1.0.0.xpi`.
- **Package for Chrome Web Store**:
  ```bash
  deno run --allow-read --allow-write scripts/package-cws.js
  ```
  Runs `auditExtensionForCws`, generates store graphics in `store/assets/`, and outputs [`dist/cws/shader-avatar-cws-v1.0.2.zip`](./dist/cws/shader-avatar-cws-v1.0.2.zip).
- **Build Safari Web Extension & Xcode Project**:
  ```bash
  deno run --allow-read --allow-write --allow-run scripts/build-safari.js
  ```
  Generates `dist/safari/web-extension/` and the macOS/iOS Swift project in `safari/Shader Avatar/` (pass `--no-xcode` to skip `xcrun safari-web-extension-converter`).
- **Install Unpacked**: Generated build files (`extension/lib/`, `extension/page-bridge.js`, `extension/icons/`, `src/pwa/icons/`) are gitignored and not committed. After cloning, run `./build-extension.sh chrome` (or `./build.sh`), then open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the `extension/` folder.

---

## Recent Milestones

Based on repository commit history:
- **Initial Showcase (`8983703`, Dec 13, 2026)**: Launched the zero-build WebGL2 showcase (`index.html`), real-time FFT/waveform GPU pipeline (`src/audio-*.js`), optional privacy-blurred camera layer (`src/camera-*.js`), and WCAG 2.2 AA accessibility suite.
- **Browser Extension, Safari Support & Reliability Overhaul (`123983f`–`2af8198`, PR `#1`, Dec 14, 2026)**: Extracted shared shaders and built the Manifest V3 extension (`extension/`), `navigator.mediaDevices` virtual avatar bridge, `options.html`, CWS packager (`scripts/package-cws.js`), cross-browser `browser.*` / `chrome.*` adapter (`src/extension/webext-api.js`), Safari 16.4–17.x `BRIDGE_PING` fallback & Xcode generator (`scripts/build-safari.js`), authenticated `MessageChannel` handshake, `_updatedAt` storage reconciliation, and `src/extension/popup-controller.js`.
- **Custom AI LLM-Generated Shaders & Live On/Off Switch (`29b27c2`–`b49bca6`, PRs `#2`–`#4`, Dec 15–17, 2026)**: Added the **Custom** tab, BYOK/local LLM client, background worker generation, static GLSL validator, 2-retry GPU compile-error repair loop, collapsible **View / Edit GLSL** editor, split local-only credential storage, and hybrid persistent live **On / Off** switching without call refresh.
- **Firefox MV3 Support, Offline PWA, Display-Site Parity & GitHub Pages (`6da8bae`–`f29de0f`, PRs `#5`–`#12`, Dec 19, 2026)**: Added Firefox `140+` MV3 `.xpi` builds and AMO audit (`scripts/build-firefox.js`), offline PWA packaging (`scripts/build-pwa.js`, `sw.js`, `manifest.webmanifest`), display-site parity controls (per-shader Sound/Camera toggles, 24-bar FFT spectrum meter, beat pulse dot, single-key shortcuts, standalone full-tab preview), and automated GitHub Pages deployment (`.github/workflows/deploy-pages.yml`).
- **Landing Site, Docs Hub, Web Custom Studio & Live-Feed Freeze (`f5b38a1`–`f184e3f`, PRs `#13`–`#16`, Dec 22–23, 2026)**: Shipped the multi-page landing/docs/privacy hub (`index.html`, `docs.html`, `privacy.html`, `src/site-config.js`, `src/site-ui.js`, `src/docs-search.js`), ported the shared **Custom** AI studio and JSON export/import to the web app (`src/custom-shader-panel.js`), added JSDoc contract coverage, and fixed **Pause** to freeze live outgoing WebRTC feeds and raw webcam passthrough (`"FROZEN"` vs `"OFF"` badges).
- **Two-Stage Prompt Refinement, Single-Layer Safety, Fast-Lite Defaults, Code Quality & MIT License (`9649483`–`3abd978`, PRs `#17`–`#34`, Dec 23–25, 2026)**: Added Stage 1→Stage 2 pre-generate prompt refinement (`refineShaderPrompt`), ~50% boilerplate reduction (`MAX_REFINED_PROMPT_LENGTH = 800`), proportional facial feature SDF rules (explicit requests only) and front-facing non-revolving animal/mammal head masks with talking mouths, single-shader-layer enforcement (offscreen FBO clearing, `gl.disable(gl.BLEND)`, `discard;` ban, `requestId`-deduplicated promotion, sandbox self-interception bypass), endpoint-specific model dropdowns defaulting to fast-lite models (`gemini-3.5-flash-lite`, `gpt-6-luna`, `claude-haiku-5-5`, `qwen2.5-coder`, `google/gemini-3.5-flash-lite`), `1500ms` inter-request pacing, MIT license & open-source community docs, `deno.json` + `./format.sh` + `./test.sh` + `.githooks/pre-push` + macOS `.github/workflows/pr-checks.yml`, and untracking of generated build artifacts (with hash stamping moved strictly to `dist/pwa/sw.js`).
- **Narrowed Host Permissions & Chrome Web Store Launch (`96055a3`, `f5b587c`, PRs `#35`–`#36`, Dec 24–25, 2026)**: Replaced broad static `https://*/*` `content_scripts` with 13 explicit built-in call-site patterns plus `activeTab` + `scripting` on-demand **"Enable on `<host>`"** and **Custom Call Sites** management, and **published Gravatar V2 v1.0.0 to the Chrome Web Store on December 25, 2026** — [https://chromewebstore.google.com/detail/gravatar-v2-—-audio-react/bhkblfdaedmephdohehdgcbldjmdihak](https://chromewebstore.google.com/detail/gravatar-v2-—-audio-react/bhkblfdaedmephdohehdgcbldjmdihak).

---

## Testing & Documentation

Requires [Deno](https://deno.com/) (zero external dependencies). Because generated build outputs are gitignored, run `./build.sh` once after cloning before running tests:

```bash
# Build generated files required by tests and unpacked extension loading
./build.sh

# Check and fix code formatting (JS, JSON, and workflow YAML per deno.json)
./format.sh --check          # or: deno fmt --check
./format.sh                  # or: deno fmt

# Lint JavaScript source, scripts, and tests (per deno.json)
deno lint

# Run the full unit and contract test suite (add --check to run deno check first)
./test.sh                    # or: deno test --allow-read
./test.sh --check

# Type-check JSDoc annotations across src/ and scripts/
deno check src/*.js src/pwa/*.js src/shaders/*.js src/llm/*.js src/extension/*.js scripts/*.js

# Inspect generated JSDoc API reference
deno doc src/audio-analysis.js src/audio-capture.js src/audio-gpu.js src/camera-capture.js src/camera-gpu.js src/custom-shader-panel.js src/pwa/pwa-register.js src/avatar-engine.js src/avatar-media-bridge.js src/avatar-settings.js src/shaders/avatar-shaders.js src/shaders/custom-shader-validator.js src/llm/shader-prompt.js src/llm/shader-llm-client.js src/extension/webext-api.js src/extension/popup-controller.js
```

### Local Git Hooks (Pre-Push)

Enable the version-controlled `pre-push` hook once per clone so every push runs `deno fmt --check`, `deno lint`, `./build.sh`, `deno check src/*.js src/pwa/*.js src/shaders/*.js src/llm/*.js src/extension/*.js scripts/*.js`, and `./test.sh` (`deno test --allow-read`) in order—matching `.github/workflows/pr-checks.yml`—and aborts if any step exits non-zero:

```bash
./setup-hooks.sh             # Configure core.hooksPath=.githooks and ensure executable bit
./setup-hooks.sh --status    # Check active core.hooksPath and pre-push hook status
./setup-hooks.sh --uninstall # Unset local core.hooksPath
```

Delete-only pushes (all-zero local OIDs) skip the checks automatically.

---

## Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](./CONTRIBUTING.md) for setup, quality gates, and project guidelines, and follow our [Code of Conduct](./CODE_OF_CONDUCT.md).

## Security

To report a security vulnerability privately, see [SECURITY.md](./SECURITY.md) rather than opening a public issue.

## License

This project is open source under the [MIT License](./LICENSE) — Copyright (c) 2026 Shader Avatar Contributors.
