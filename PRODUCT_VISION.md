# Shader Avatar — Product Vision & Engineering Reference

Consolidated product vision, architecture, three-tier distribution roadmap, cross-browser compatibility reference, and durable media/UX engineering invariants for the WebGL2 audio-reactive shader suite and **Shader Avatar** browser extensions.

---

## 1. Product Vision & Core Principles

Turn the project's real-time **WebGL2 (GLSL ES 3.00)** fragment shaders into a **portable, 100% client-side, privacy-first visual presence** that works both as a standalone web visualizer and as a personal audio-reactive video/audio avatar in browser-based calls—including **Google Meet, Zoom Web, Microsoft Teams Web, Discord Web, Slack Huddles, Jitsi Meet, Gather**, and any standard WebRTC web app—without installing OS-level virtual camera drivers or uploading media to external servers.

### Core Principles
- **100% Client-Side Media Processing**: All WebGL2 rendering, FFT/waveform analysis, camera compositing, and privacy blurring execute locally on the user's GPU and CPU. No video, audio, or telemetry leaves the device.
- **Privacy by Default**: Microphone and camera inputs start **off** by default. When the optional camera layer is enabled, **Privacy Blur** is enabled by default and enforced in hardware (`CAMERA_PREP_FRAGMENT_SHADER` -> `TEXTURE3`) before any custom or built-in shader can sample camera pixels. Disabling the camera or ending a call immediately stops the underlying hardware `MediaStreamTrack`.
- **Zero-Telemetry & Least Privilege**: Extension manifests request `["storage", "activeTab", "scripting"]`, restrict static `content_scripts` to **13 explicit built-in call-site patterns** (eliminating broad `https://*/*` install warnings), and request `optional_host_permissions` on demand strictly for unlisted custom HTTPS call sites (`scripting.registerContentScripts()`) and optional user-configured LLM endpoints.
- **Open-Source (MIT License)**: Published under the [MIT License](./LICENSE) with community and security policies ([`CONTRIBUTING.md`](./CONTRIBUTING.md), [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md), [`SECURITY.md`](./SECURITY.md)).
- **Zero External Runtime Dependencies**: Built on native browser ES modules, WebGL2, Web Audio, and zero-dependency **Deno** scripts for bundling, auditing, packaging, and testing (no Node.js/npm required for core builds).
- **Portable Avatar Identity**: Versioned JSON settings (`version: 1`) persist across tabs/devices and export/import as `.json` profiles (including optional validated custom GLSL, never API credentials).
- **Accessible by Design (WCAG 2.2 AA)**: Semantic landmarks, WAI-ARIA `tablist`/`tab`/`tabpanel` with roving `tabindex`, matching visible labels and accessible names, dynamic `aria-valuetext`, high-contrast `#fde047` focus outlines, `@media (forced-colors: active)` support, `Reduce Motion`, and toggleable single-key shortcuts.
- **User-Space macOS Workflows**: Development, Deno tests, extension builds, CWS/Firefox packaging, and unsigned Safari `xcodebuild` (`CODE_SIGNING_ALLOWED=NO`) all run under standard non-admin accounts (e.g., `lukegaming`) without `sudo`. Elevated privileges (`su localadmin`) are only required for OS-level `/Applications` installs or signed Tier 3 `CMIOExtension` system-extension activation.

---

## 2. Product Surface (Current State)

### Standalone Web App (`src/pwa/index.html`)
A zero-build, browser-native suite of **4 interactive WebGL2 (GLSL ES 3.00) shader modes** powered by the shared `createAvatarEngine()` and `src/custom-shader-panel.js` modules over `http://localhost` (or HTTPS), with shared live audio, optional camera layers, and portable **Export / Import JSON** (`shader-avatar-profile.json`):

| Key | Hash | Shader | Description & Audio Reactivity |
| --- | --- | --- | --- |
| `1` | `#horizon` | **Sonic Horizon** | Raymarched retro-futuristic wireframe canyon & sliced sunset (plus **Midnight Moon** variant). Live FFT sculpts mountain ridges; waveform ripples the horizon and solar/lunar ring. |
| `2` | `#singularity` | **Singularity** | Relativistic black hole with gravitational lensing, warped starfield, and Doppler-beamed accretion disk. FFT maps radially across plasma filaments; waveform ripples the photon/Einstein ring. |
| `3` | `#voice` | **Voice Orb** | Calm, studio-lit 3D liquid glass sphere tuned for human speech (`mid` + `rms` + waveform rings) that smoothly dims into a low-lit standby glow during silence while live audio is recording. |
| `4` | `#custom` | **Custom** | Ported extension Custom AI tab: starter prompt chips, session-only BYOK/Ollama generation (with 2-retry GPU auto-repair), collapsible **View / Edit GLSL**, **Revert**, and **Export / Import JSON** (`shader-avatar-profile.json`). |

- **Audio Input Bar**: Captures **Mic / Input** (raw music-friendly constraints with AEC/NS/AGC disabled) or **Device / Tab** (`getDisplayMedia`), with Gain (`0.2x–3.0x`), Reactivity (`0.0–2.0`), device picker, 24-bar spectrum meter, and per-shader **Sound** toggles.
- **Camera Layer Bar**: Optional video-only webcam capture (`audio: false`), **Mirror**, **Blur Camera** (mipmap + wide-radius 2-ring Gaussian wash), 5 blend modes (**Screen**, **Additive**, **Luma Key**, **Normal**, **Overlay**), `0%–100%` shader opacity, and per-shader **Camera** toggles.
- **Sandbox Self-Interception Bypass**: `src/pwa/index.html` declares `data-shader-avatar-app="true"` and `<meta name="shader-avatar-sandbox" content="true" />`, allowing `avatar-media-bridge.js` to bypass extension interception on Shader Avatar's own pages while `camera-capture.js` and `audio-capture.js` filter out virtual avatar devices so shaders never double-layer.

### Personal Video-Call Browser Extension (`extension/`)
Manifest V3 extensions — published as **Gravatar V2 — Audio-reactive real-time shader avatars for browser calls** on the [Chrome Web Store](https://chromewebstore.google.com/detail/gravatar-v2-—-audio-react/bhkblfdaedmephdohehdgcbldjmdihak) (December 25, 2026) — inject **4 avatar modes** directly into outgoing browser WebRTC streams:
- **Voice Orb**: Speech-reactive liquid glass sphere with silence dimming and 4 studio palettes.
- **Singularity**: Lensed black hole with FFT accretion filaments, waveform photon ring, and 4 cosmic palettes.
- **Sonic Horizon**: Raymarched wireframe canyon with 5 palettes (including **Midnight Moon (Night)**), Speed/Peaks sliders, drag steering with idle spring-back, and altitude zoom.
- **Custom AI (LLM-Generated GLSL)**: Users describe any avatar in natural language (up to 500 chars) or select a starter chip in the popup's **Custom** tab.
  - **Fast-Lite Default Models, BYOK & Local Providers (`extension/options.html` & Web Live Demo)**: Endpoint-specific **Model** dropdown defaulting to fast, retry-friendly lite models with higher-tier presets and a **Custom model…** input across **Google Gemini API (Recommended — Free Tier)** (`gemini-3.5-flash-lite` default; `gemini-3.8-flash`, `gemini-4-hydrogen`, `gemini-4-neon`, `gemini-4-carbon`), **OpenAI** (`gpt-6-luna` default; `gpt-5-nano`, `gpt-5-mini`, `gpt-6-sol`, `gpt-6-astra`), **Anthropic Claude** (`claude-haiku-5-5` default; `claude-sonnet-5-6`, `claude-opus-5-6`), and **OpenAI-Compatible / Ollama / Custom Proxy** (`qwen2.5-coder` local default, plus automatic OpenRouter presets defaulting to `google/gemini-3.5-flash-lite`). Enforces a `1500ms` inter-request cooldown (`MIN_LLM_REQUEST_PAUSE_MS`), tracks per-session LLM HTTP requests strictly in memory, and triggers one-click fallback model switching only on canonical API rate-limit/quota/overload responses (`429`, `529`, `402`, or provider error codes). Auto-migrates retired `gemini-2.5-flash`, `gemini-2.0-flash`, `gemini-1.5-flash`, `gemini-1.5-pro`, `gpt-4o-mini`, and Claude 3.5 Sonnet IDs while preserving explicit and custom models.
  - **Two-Stage Pre-Generate Prompt Refinement & Token Efficiency ([`src/llm/shader-prompt.js`](./src/llm/shader-prompt.js))**: A core pillar of the Custom AI experience, [`src/llm/shader-prompt.js`](./src/llm/shader-prompt.js) takes the user's natural-language avatar description and refines it into a GLSL-suitable art-direction brief before code generation and auto-repair. Stage 1 (`refineShaderPrompt`) rewrites raw input into a concise (`<= 800`-char) plain-text GLSL ES 3.00 brief before Stage 2 (`generateShader`), falling back gracefully to the sanitized user prompt on soft failures and skipping Stage 1 on repair retries. Prompts cut fixed boilerplate by ~50% while enforcing single-layer clean negative space, full audio reactivity, `<= 3 Hz` photosensitivity safety, proportional facial features only when explicitly requested, and front-facing non-revolving animal/mammal head masks with talking mouths. See [SHADER_PROMPT.md](./SHADER_PROMPT.md) for the full Refine → Generate → Fix breakdown.
  - **Background Orchestration**: LLM requests execute in `extension/background.js` with `storage.session`-backed progress (`shaderAvatarCustomGenState`) so closing and reopening the popup preserves and promotes the result.
  - **Validation, Auto-Repair & GPU Safety**: Static GLSL ES 3.00 validator (`src/shaders/custom-shader-validator.js`) strips markdown fences, enforces a 24 KB cap, requires `#version 300 es`, `precision`, `void main()`, `out vec4 fragColor;`, balanced delimiters, and rejects `discard;`, `#extension`, and unbounded loops (`while`, `do-while`, `for(;;)`). Candidate shaders compile in the popup preview canvas before going live, with up to **2 automatic repair retries** sending `gl.getShaderInfoLog()` back to the LLM. Active calls hot-swap atomically (`CUSTOM_SHADER_UPDATE`), retain the previous working shader on error, and fall back to **Voice Orb** on `webglcontextlost`.
  - **Single-Shader-Layer Enforcement**: Clears `shaderLayerTarget.fbo` before every post-composite pass, clears both offscreen FBOs and resets custom camera orbit on `setCustomShader()` swaps, calls `gl.disable(gl.BLEND)`, and deduplicates candidate promotion by `requestId` so each generated shader replaces the sole shader layer.
  - **Manual Editing**: Includes a collapsible **View / Edit GLSL** panel, `Cancel`, and `Revert`.
  - **Hardware-Enforced Camera Blur for Custom Shaders**: Shaders declaring `u_cameraTex` receive a pre-normalized, aspect-cropped, mirrored, and privacy-blurred camera feed from `CAMERA_PREP_FRAGMENT_SHADER` (`TEXTURE3`), skipping redundant post-compositing while keeping un-blurred pixels inaccessible whenever `settings.camera.blur` is enabled.

### Call & Profile Controls
- **Call Modes**: **Replace Default Camera** (automatic `getUserMedia` interception) or **Virtual Device Only** (exposes *Shader Avatar Camera* and *Shader Avatar Mic* in `enumerateDevices()`).
- **On-Demand Custom Call Sites**: Static `content_scripts` cover 13 built-in call-site patterns out of the box. Any unlisted HTTPS call portal can be activated persistently from the popup (**Enable on `<host>`** → **Reload Tab**) or managed under **Setup & Privacy → Custom Call Sites**.
- **Outgoing Mic Modes**: **Clean Passthrough**, **Studio Voice** (high-pass + gentle compression), or **Mute (Standby)**.
- **Live Output Tuning**: Resolution (`720p` / `480p` / `360p`), FPS (`24` / `30` / `60`), **Pause / Resume** true live-feed freeze ("Dropped Connection" mode freezing shaders, camera layers, and raw webcam passthrough with `"FROZEN"` vs `"OFF"` badges), Reduce Motion, per-shader **Sound** and **Camera** toggles, mic/camera device pickers, 24-bar FFT spectrum meter + linear input level meter + header beat pulse dot, decoupled **Test Mic** / **Device / Tab** / **Test Camera** preview buttons, **Fullscreen** preview (`popup.html?standalone=1` fallback from the action popup), double-click view reset, single-key shortcuts (`1`–`4`, `P`, `F`) with opt-out toggle, full-tab permission onboarding (`options.html#permissions`), and `.json` export/import.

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
  end

  subgraph Targets["Client-Side Distribution Tiers"]
    PWA["Tier 1: Offline PWA, Docs & Privacy Hub\n(Shipped — GitHub Pages / dist/pwa/)"]
    CWS["Tier 2a: Chrome Web Store (MV3)\n(Published v1.0.0 — Dec 25, 2026)"]
    FF["Tier 2b: Firefox 140+ (MV3)\n(Built — dist/firefox/ .xpi)"]
    SAF["Tier 2c: Safari 16.4+/18+ (MV3)\n(Built — dist/safari/ + Xcode App)"]
    DESK["Tier 3: Native Desktop Virtual Cam\n(macOS CMIOExtension — Planned)"]
  end

  SH --> PWA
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

### Tier 1 — Installable Offline PWA, Landing Page, Docs & Privacy Hub *(Shipped)*
- **Best for**: Zero-admin install on macOS, Windows, Linux, and mobile; interactive try-before-you-install WebGL2 demo; searchable extension documentation (`./docs.html`); hosted store-ready privacy policy (`./privacy.html`); offline launch; screen-share or OBS Virtual Camera capture.
- **Scope**: Three-page static multi-page PWA (`src/pwa/index.html`, `src/pwa/docs.html`, `src/pwa/privacy.html`, `src/pwa/styles/site.css`), W3C `src/pwa/manifest.webmanifest` (with `./docs.html` and `#horizon` / `#singularity` / `#voice` / `#custom` shortcuts), `createAvatarEngine()` + shared `src/custom-shader-panel.js` **Custom** tab with session-only BYOK/Ollama and **Export / Import JSON** (`shader-avatar-profile.json`), offline cache-first Service Worker (`src/pwa/sw.js` tracked as a clean template with SHA-256 `CACHE_VERSION` stamped strictly into `dist/pwa/sw.js`, per-page navigation cache isolation, `updateViaCache: "none"`, `!response.redirected`, and trailing-slash scope isolation), centralized store registry & browser detection (`src/pwa/site-config.js`, `src/pwa/site-ui.js`), accessible docs search (`src/pwa/docs-search.js`), generated `any` + `maskable` + Apple Touch PNG icons (`src/pwa/icons/` is gitignored and built by `./build-pwa.sh`), subpath-safe relative URLs, `dist/pwa/` staging with `.nojekyll` and `auditPagesBundle()`, and local `--subpath` preview (`./build-pwa.sh --serve --subpath <repo>`). Planned expansion adds `16:9` Call HD resolution and `?clean=1` borderless clean-feed pop-out window.
- **Active Plans**: See [`.agents/plans/offline-pwa.plan.md`](./.agents/plans/offline-pwa.plan.md) and [`.agents/plans/pwa-github-pages-deployment.plan.md`](./.agents/plans/pwa-github-pages-deployment.plan.md).

### Tier 2 — Cross-Browser Manifest V3 Virtual Avatar Extensions *(Chrome Web Store Live; Firefox & Safari Built)*
- **Best for**: Direct outgoing camera and microphone injection into browser-based video calls with zero OS drivers or admin privileges.
- **Targets**:
  - **Chrome / Edge / Brave / Arc (Published — Dec 25, 2026)**: **Gravatar V2 v1.0.0** is live on the [Chrome Web Store](https://chromewebstore.google.com/detail/gravatar-v2-—-audio-react/bhkblfdaedmephdohehdgcbldjmdihak) (`status: "live"` in `src/pwa/site-config.js`).
  - **Firefox `140+` (`dist/firefox/`)**: AMO-audited `.xpi` packaged and staged (`coming-soon`).
  - **Safari `16.4+` / `18+` (`dist/safari/` -> `safari/Shader Avatar/`)**: Web Extension & Xcode project packaged and staged (`coming-soon`).

### Tier 3 — Native Desktop Virtual Camera *(Planned)*
- **Best for**: Native desktop call clients (**Zoom Desktop, FaceTime, Discord Desktop, Teams Desktop, Slack Desktop**).
- **Approach**: macOS **CoreMediaIO Camera Extension (`CMIOExtension`)** written in Swift paired with a lightweight `WKWebView` host app embedding the web app bundle.
- **Permissions & Alternative**: Activating a macOS `CMIOExtension` requires Apple Developer code signing, notarization, and administrator approval (`su localadmin` on standard accounts). Until signing is set up, Tier 1 clean-feed capture with **OBS Virtual Camera** (macOS/Windows/Linux) provides an immediate zero-admin alternative.

### Recent Shipped Milestones
- **December 25, 2026 — Chrome Web Store v1.0.0 Launch**: Published **Gravatar V2 — Audio-reactive real-time shader avatars for browser calls** to the Chrome Web Store at [https://chromewebstore.google.com/detail/gravatar-v2-—-audio-react/bhkblfdaedmephdohehdgcbldjmdihak](https://chromewebstore.google.com/detail/gravatar-v2-—-audio-react/bhkblfdaedmephdohehdgcbldjmdihak), with narrowed static host permissions (13 explicit built-in call-site patterns) and `activeTab` + `scripting` on-demand **Custom Call Sites**.
- **December 23–25, 2026 — Prompt Refinement, Single-Layer Safety, Fast-Lite Defaults & Quality Gates**: Shipped Stage 1→Stage 2 pre-generate prompt refinement with ~50% boilerplate reduction, proportional facial feature SDF rules (explicit requests only) and front-facing non-revolving animal/mammal head masks with talking mouths, single-shader-layer enforcement (FBO clearing, `gl.disable(gl.BLEND)`, `discard;` rejection, sandbox bypass), fast-lite default LLM models and `1500ms` request pacing, live-feed pause/freeze ("Dropped Connection" mode), MIT open-source release, `deno.json` + `./format.sh` + `./test.sh` + `.githooks/pre-push` + macOS `.github/workflows/pr-checks.yml`, and untracking of generated build artifacts.
- **December 19–23, 2026 — Offline PWA, Docs Hub & Cross-Browser Extensions**: Shipped the three-page offline PWA / docs / privacy hub (`src/pwa/index.html`, `src/pwa/docs.html`, `src/pwa/privacy.html`), ported the shared **Custom** AI studio and JSON export/import to the web app, added Firefox `140+` MV3 `.xpi` builds, display-site parity controls, and automated GitHub Pages deployment.

---

## 4. Core Architecture & Module Map

### Shared `src/` Modules
| Module | Role |
| --- | --- |
| `src/shaders/avatar-shaders.js` | Single source of truth for `VERTEX_SHADER`, `HORIZON_FRAGMENT_SHADER`, `VOICE_ORB_FRAGMENT_SHADER`, `SINGULARITY_FRAGMENT_SHADER`, `DEFAULT_CUSTOM_FRAGMENT_SHADER`, `CAMERA_PREP_FRAGMENT_SHADER`, `COMPOSITE_FRAGMENT_SHADER`, camera defaults, and palette/parameter metadata. |
| `src/shaders/custom-shader-validator.js` | GLSL ES 3.00 fence extraction, size cap (`24 KB`), uniform allowlist (`CUSTOM_SHADER_UNIFORMS`), contract checks, balanced delimiter verification, and `discard;` / `#extension` / unbounded-loop guardrails. |
| `src/avatar-settings.js` | Versioned (`version: 1`) settings schema, clamping/sanitization (including optional `camera.deviceId` / `audio.deviceId` and `custom` prompt metadata), nested merge, resolution helpers, and JSON export/import. |
| `src/audio-analysis.js` | Canonical `ANALYSER_CONFIG`, Hz-accurate band energy (`bass`, `mid`, `high`, `rms`), smoothing, adaptive onset detection, and `512×2` `R8` texture packing. |
| `src/audio-capture.js` | Dependency-injected Mic/Input and Device/Tab Web Audio capture controller for standalone app and popup preview. |
| `src/audio-gpu.js` | WebGL2 `512×2` `R8` audio texture (`TEXTURE0`) helpers and per-frame uniform builder. |
| `src/camera-capture.js` | Dependency-injected optional webcam capture controller and device picker (filtering out virtual avatar devices). |
| `src/camera-gpu.js` | WebGL2 camera texture (`TEXTURE1`), `ensureCameraTextureMipmaps` blur helper for frozen frames, offscreen shader layer FBO (`TEXTURE2`) / camera prep FBO (`TEXTURE3`), and compositing state builder. |
| `src/custom-shader-panel.js` | Shared Custom AI studio panel (starter chips, prompt refinement progress, `requestId`-deduplicated promotion, GLSL editor, Revert, JSON export/import) used by both `src/pwa/index.html` and the extension popup. |
| `src/pwa/pwa-register.js` | Dependency-injected Service Worker registration (`updateViaCache: "none"`), install prompt, and offline status controller. |
| `src/pwa/site-config.js` | Marketplace registry (live Chrome Web Store URL), browser detection, supported platforms, and safe store action resolver. |
| `src/pwa/site-ui.js` | Shared navigation active state, store install card renderer, and PWA header wiring. |
| `src/pwa/docs-search.js` | Accessible multi-term literal documentation search controller for `src/pwa/docs.html`. |
| `src/avatar-audio-pipeline.js` | Outgoing WebRTC mic graph supporting `passthrough`, `studio`, and `mute`, non-destructive `setBypass()`, lazy `AudioContext`, and `mutedByExtension` ownership tracking. |
| `src/avatar-engine.js` | Reusable WebGL2 engine compiling built-in, custom, camera-prep, and composite programs; atomic custom shader hot-swap with offscreen FBO clearing & orbit reset; true live-feed pause/freeze; `enabled === false` raw camera passthrough; `webglcontextlost` fallback; hybrid `rAF` + background `setInterval` keep-alive; and `captureStream()`. |
| `src/avatar-media-bridge.js` | Dependency-injected `navigator.mediaDevices` bridge (`enumerateDevices` + `getUserMedia`) with sandbox self-interception bypass, virtual devices, hybrid persistent switchable sessions, shared physical camera & audio bus, recursive constraint sanitization, and `devicechange` dispatch. |
| `src/llm/shader-prompt.js` | Core natural-language-to-GLSL prompt module driving the **Refine → Generate → Fix** pipeline (`PROMPT_REFINEMENT_SYSTEM_PROMPT`, `SHADER_SYSTEM_PROMPT`, `MAX_REFINED_PROMPT_LENGTH = 800`), starter prompt chips, animal/mammal head mask & proportional facial feature SDF rules, and repair templates. See [SHADER_PROMPT.md](./SHADER_PROMPT.md). |
| `src/llm/shader-llm-client.js` | BYOK/local LLM provider adapters (Gemini, OpenAI, Anthropic, OpenAI-compatible/Ollama/OpenRouter) with `refineShaderPrompt`, fast-lite defaults, endpoint-specific presets, `createLlmRequestPacer` (`1500ms` cooldown), in-memory session usage/rate-limit fallback, timeout, `AbortController` cancellation, and normalized error handling. |
| `src/extension/webext-api.js` | Cross-browser `browser.*` / `chrome.*` adapter, `_updatedAt` storage reconciliation, local-only key/GLSL/custom-site helpers, 13-pattern `CALL_SITE_ORIGINS`, dynamic `scripting.registerContentScripts` sync, synchronous host-permission helpers, accurate multi-frame tab status, and WCAG AA toolbar badge updates. |
| `src/extension/page-bridge-entry.js` | `MAIN`-world bootstrapper bundled into `extension/page-bridge.js` (IIFE, never bundles `src/llm/*` or `src/audio-capture.js`). |
| `src/extension/popup-controller.js` | Extension popup state, live preview, optimistic debounced slider updates, device pickers, level meter, on-demand **Enable on `<host>`** / **Reload Tab** bar, Custom AI loop, inline two-step reset confirmation, and profile actions. |

### Custom Shader Prompt Pipeline (`src/llm/shader-prompt.js`)
[`src/llm/shader-prompt.js`](./src/llm/shader-prompt.js) bridges casual natural-language avatar descriptions and strict, privacy-safe WebGL2 GLSL ES 3.00 shaders across three steps:
- **Refine (`buildRefinementMessages`)**: Translates `<user_prompt>` into a concise (`~250–450` chars, max `800`) plain-text visual brief emphasizing a single foreground layer, clean negative space, compound 2D/3D SDF/raymarched craft, conditional front-facing animal/mammal masks and explicit-only proportional facial features, whole-avatar audio reactivity, and `<= 3 Hz` motion safety.
- **Generate (`buildGenerationMessages`)**: Combines `<avatar_description>` (primary intent) and optional `<refined_prompt>` (visual direction) with `SHADER_SYSTEM_PROMPT` to enforce UV framing/codec robustness, audio bands/FFT/envelope/states, privacy-first camera compositing (`u_cameraTex`, `u_cameraBlur`, `u_cameraOpacity`), and strict GLSL ES 3.00 / GPU safety limits (typed 15-uniform allowlist, `<= 24 KB`, forbidden keywords, `const int <= 96` loops).
- **Fix / Repair (`buildRepairMessages`)**: Reuses the full `SHADER_SYSTEM_PROMPT` (skipping Stage 1) and supplies `<compiler_error>` (static validator or `gl.getShaderInfoLog()`, capped to `2000` chars) alongside UTF-8-truncated `<broken_glsl>` (`<= 24 KB`) to resolve errors without losing concept, audio, or camera compositing.

See [SHADER_PROMPT.md](./SHADER_PROMPT.md) for the complete stage-by-stage specification and comparison table.

### Dual-World MV3 Injection & Authenticated Messaging
- Strict Content Security Policies on Google Meet, Microsoft Teams, and similar apps block inline `<script>` tags and racing ES module loads.
- `page-bridge.js` runs as a self-contained classic IIFE in `"world": "MAIN"` at `"run_at": "document_start"` (`"all_frames": true`) so `navigator.mediaDevices` is wrapped before call frameworks cache references.
- `content-script.js` runs in `"world": "ISOLATED"` at `"document_start"`, relaying settings and status over an authenticated `MessageChannel` / per-document session token so untrusted call-page scripts cannot spoof `SETTINGS_UPDATE` messages.
- `content-script.js` deduplicates identical `_updatedAt` echoes emitted by dual `storage.local` + `storage.sync` writes while keeping `{ force: true }` delivery for late `SETTINGS_REQUEST` hydrations.

### Split Storage & Security Boundary
- **`shaderAvatarSettings`** (`storage.sync` + `storage.local`): Compact preferences (`< 2 KB`, well under the 8,192-byte `storage.sync` per-item cap), reconciled by monotonic `_updatedAt` timestamps so a `storage.sync` quota failure never lets stale sync data shadow newer local writes.
- **`shaderAvatarCustomShader`** (`storage.local` only): Compiled custom GLSL source (capped at 24 KB), `previousGlsl` for revert, and prompt metadata. Never synced to `storage.sync`.
- **`shaderAvatarLlmConfig`** (`storage.local` only): Provider, endpoint URL, model, and API key. Never synced, never included in exported JSON profiles, and never forwarded to `content-script.js` or `MAIN`-world `page-bridge.js`.
- **`shaderAvatarCustomSites`** (`storage.local` only): User-enabled custom HTTPS call-site origin patterns (max 50, excluding built-in sites), kept separate from LLM endpoint origins so granting an LLM API host never injects content scripts into API domains.
- **`shaderAvatarCustomGenState`** (`storage.session` with `storage.local` fallback): In-flight generation state (`idle` / `refining` / `generating` / `repairing` / `ready` / `error`) so reopening the popup mid-request restores live progress.

### Texture Unit Allocation
- `TEXTURE0`: `audioTex` (`512×2` `R8` — row `0` at `v = 0.25` FFT spectrum; row `1` at `v = 0.75` oscilloscope waveform).
- `TEXTURE1`: `cameraTex` (raw webcam frame, or `1×1` black fallback when camera is off).
- `TEXTURE2`: `shaderLayerTarget.texture` (offscreen shader output for `fs-composite` when compositing built-in shaders or custom shaders that omit `u_cameraTex`).
- `TEXTURE3`: `cameraInputTarget.texture` (pre-normalized, aspect-cropped, mirrored, and hardware-enforced privacy-blurred feed for custom shaders declaring `u_cameraTex`, and for raw passthrough when `enabled === false`).

### Background-Tab Keep-Alive
Browsers throttle `requestAnimationFrame` to 0–1 FPS when a call tab loses focus. `AvatarEngine` pairs `rAF` pacing (while visible) with an automatic `setInterval` fallback driven by `visibilitychange` (while `document.hidden === true`) so `canvas.captureStream()` continues emitting frames in backgrounded call tabs.

---

## 5. Cross-Browser Compatibility & Distribution Targets

### Chrome / Edge / Brave / Arc
- **Published Status**: **Live on the Chrome Web Store** (v1.0.0, published **December 25, 2026**) — [https://chromewebstore.google.com/detail/gravatar-v2-—-audio-react/bhkblfdaedmephdohehdgcbldjmdihak](https://chromewebstore.google.com/detail/gravatar-v2-—-audio-react/bhkblfdaedmephdohehdgcbldjmdihak).
- **Manifest & Scope**: `extension/manifest.json` uses MV3 `service_worker` (`background.js`, `"type": "module"`), `"permissions": ["storage", "activeTab", "scripting"]`, `"optional_host_permissions": ["https://*/*", "http://localhost/*", "http://127.0.0.1/*"]`, and dual-world `content_scripts` scoped to **13 explicit built-in call-site patterns** (Google Meet, Zoom Web, Slack, Microsoft Teams, Discord Web, Jitsi Meet, Gather, Webex, Whereby, `webrtc.github.io`, `http://localhost/*`, and `http://127.0.0.1/*`). Unlisted HTTPS call portals activate persistently on demand via `permissions.request()` + `scripting.registerContentScripts()`.
- **Packager & Audit**: `scripts/package-cws.js` rebuilds `extension/`, generates CWS-compliant PNG graphics in `store/assets/`, executes `auditExtensionForCws` (rejecting broad static wildcard patterns such as `https://*/*`, `http://*/*`, `*://*/*`, or `<all_urls>` in `content_scripts[].matches`), and produces `dist/cws/shader-avatar-cws-v1.0.0.zip` plus SHA-256 metadata in `dist/cws/release-manifest.json`.
- **Store Metadata**: Copy-paste listing metadata, permission justifications, and reviewer verification steps live in [`store/STORE_LISTING.md`](./store/STORE_LISTING.md) and [`store/PRIVACY_POLICY.md`](./store/PRIVACY_POLICY.md).

### Firefox (140+ MV3 & AMO)
- **Manifest Transform (`scripts/build-firefox.js`)**: Keeps `extension/manifest.json` CWS-compliant by generating a dedicated `dist/firefox/web-extension/manifest.json`:
  - Strips Chrome-only keys (`minimum_chrome_version`, `version_name`) and omits `web_accessible_resources` (prevents extension fingerprinting; unnecessary on Firefox `140+`).
  - Converts `background` to a non-persistent ES-module event page: `{ "scripts": ["background.js"], "type": "module" }`.
  - Adds `browser_specific_settings.gecko`: `id: "shader-avatar@shaderavatar.app"`, `strict_min_version: "140.0"`, and `data_collection_permissions: { "required": ["none"] }`.
  - Retains `permissions: ["storage", "activeTab", "scripting"]`, `optional_host_permissions`, and dual-world `content_scripts` (13 built-in call-site patterns).
- **Runtime Compatibility Fixes**:
  - **Synchronous `permissions.request()`**: Click handlers in `extension/options.js` (**Save & Grant Host Access**, **Test Connection**, **Grant Call Site Access**) invoke `permissions.request()` synchronously before any `await` so Firefox does not reject with a user-input-handler error.
  - **Opt-in Call Site Access**: `extension/options.html` / `options.js` provide a **Grant Call Site Access** button requesting the 13 explicit built-in `CALL_SITE_ORIGINS` (rather than `https://*/*`) with browser-neutral `storage.local` / `storage.sync` copy, alongside the **Custom Call Sites** manager for unlisted HTTPS origins.
  - **Inline Two-Step Reset Confirmation**: Avoids native `window.confirm()` inside action popups (which steals focus and immediately closes Firefox popups). **Reset Defaults** arms `"Confirm Reset?"` for 5 seconds and resets on the second click (keeping injected `confirmFn` overrides for tests).
  - **AMO-Clean DOM Clearing**: `populateDeviceSelect()` uses `replaceChildren()` (with `textContent = ""` fallback) instead of `.innerHTML`.
  - **`captureStream(0)` Track Guard**: `src/avatar-engine.js` verifies `typeof track.requestFrame === "function"` on zero-FPS tracks, stopping the track and falling back to `canvas.captureStream(fps)` if unavailable.
  - **Async Message Rejection Safety**: Every async `runtime.onMessage` branch in `extension/background.js` chains `.catch()` so `sendResponse({ ok: false, code: "INTERNAL", error })` always runs instead of hanging promise-based `browser.runtime.sendMessage`.
- **Build, Audit & AMO Notes**: `scripts/build-firefox.js` runs `auditExtensionForFirefox()` (blocking `eval()`, `new Function()`, `document.write()`, `.innerHTML =`, inline `<script>`, and remote assets), emits `dist/firefox/shader-avatar-firefox-v1.0.0.xpi` and `dist/firefox/release-manifest.json`. Optional maintainer check: `npx --yes web-ext lint -s dist/firefox/web-extension`. Finalize the permanent `browser_specific_settings.gecko.id` and confirm `data_collection_permissions` stance for optional BYOK prompts before the first AMO submission.

### Safari (16.4+ / 18+ & Xcode)
- **Manifest Transform (`scripts/build-safari.js`)**: Generates `dist/safari/web-extension/manifest.json` by stripping Chrome-only keys (`minimum_chrome_version`, `version_name`), adding Retina `256×256` and `512×512` PNG icons, adding `web_accessible_resources` for `page-bridge.js` on `https://*/*` (so fallback injection also works on dynamically enabled custom HTTPS call sites), and setting `"browser_specific_settings": { "safari": { "strict_min_version": "16.4" } }`.
- **Dual-Path `MAIN`-World Injection**: Safari 18+ supports `"world": "MAIN"` natively. For Safari 16.4–17.x, `extension/content-script.js` sends `BRIDGE_PING`; if no `BRIDGE_PONG` arrives within `60ms` (and `web_accessible_resources` is declared), it injects `<script src="page-bridge.js">` and removes the tag after load. `syncCustomCallSiteContentScripts()` also falls back gracefully on Safari 16.4 by registering only the `ISOLATED` script if `world: "MAIN"` throws. Chrome builds without `web_accessible_resources` suppress this fallback so slow SPAs never log `Denying load of chrome-extension://...` errors.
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
- **DSP Timing & Bundle Hygiene**: `AvatarEngine` and `src/pwa/index.html` pass `rawDt` (not `reducedMotion`-scaled `dt`) into `analyzer.update()`, skip `audioReader()` / texture upload and reset `analyzer` when `!settings.audio.reactive` or `samples === null`, and guard audio/upload calls inside `try/catch`. `ANALYSER_CONFIG` lives in `src/audio-analysis.js` so `extension/page-bridge.js` does not bundle unused `src/audio-capture.js`.
- **Observability**: `AvatarBridgeStatus` exposes accurate `audioReactiveRunning`, `audioContextState`, and `lastAudioError`; the popup offers a physical `audio.deviceId` selector and live input level meter.

### Live-Feed Pause / Freeze ("Dropped Connection" Mode)
- **Freezes Inputs, Keeps WebRTC Alive**: Pausing freezes `simTime`, orbit smoothing (`smooth = 0`), cached `frozenFrameAudio` + `audioTex`, and `cameraTex` uploads across built-in shaders, custom shaders, camera-layered avatars, and raw webcam passthrough (`Avatar Off`), while continuing deterministic redraws and `finishFrame()` so WebRTC streams never go black under `preserveDrawingBuffer: false`.
- **Privacy Enforcement While Frozen**: Detaching the camera still clears `cameraTex`; enabling **Privacy Blur** while paused invokes `ensureCameraTextureMipmaps(gl, cameraTex)` on the already-frozen frame without grabbing new webcam pixels.
- **Honest Status & Badges**: `AvatarBridgeStatus` exposes `paused` and gates `audioReactiveRunning` with `!settings.paused`. Preview badges distinguish `"FROZEN"` (`settings.paused`) from `"OFF"` (`!settings.enabled && !settings.paused`), and `#beat-dot` stops while frozen.

### Single-Shader-Layer Enforcement
- **Clean Offscreen FBOs & Blend State**: `AvatarEngine` disables `gl.BLEND` before drawing, clears `shaderLayerTarget.fbo` to `(0, 0, 0, 0)` before every `usePostComposite` draw pass, and clears both `shaderLayerTarget.fbo` and `cameraInputTarget.fbo` while resetting `customCam`/`customTarget` to `DEFAULT_CUSTOM_CAMERA` on `setCustomShader()` swaps.
- **Static `discard;` Ban**: `validateCustomGlsl()` rejects `discard;` statements after comment stripping so stale pixels can never remain trapped in offscreen targets.
- **Deduplicated Promotion**: `src/custom-shader-panel.js` tracks `activeRequestId`, `inFlightPromotionRequestId`, and `promotedRequestId` so each generation promotes at most once and stale `storage.session` events cannot overwrite newer shaders.
- **Sandbox Bypass & Virtual-Device Filtering**: `isSandboxDocument()` in `src/avatar-media-bridge.js` bypasses interception on Shader Avatar's own pages (`data-shader-avatar-app="true"` / `shader-avatar-sandbox`), and `camera-capture.js` / `audio-capture.js` filter out `shader-avatar-cam` and `shader-avatar-mic` so shaders cannot recursively stack.

### Popup, Storage & Controls Invariants
- **Optimistic UI & Quota-Safe Storage**: Range slider `"input"` events update local state, preview engine, and UI synchronously while trailing-debouncing `storage.sync` writes (`250ms`, flushing on `"change"` and `"pagehide"`) to stay below Chrome's `MAX_WRITE_OPERATIONS_PER_MINUTE = 120`. `_updatedAt` timestamp reconciliation guarantees newer `storage.local` writes are never shadowed by stale `storage.sync` snapshots.
- **Accurate Active-Tab Status**: `queryActiveTabStatus()` distinguishes uninjected tabs (`injected: false`) from idle/active bridges, `content-script.js` handles `GET_TAB_STATUS` asynchronously for a fresh `STATUS_UPDATE` (with short timeout fallback), active call frames are preferred across `all_frames: true`, and the popup refreshes status after patches and subscribes to `storage.onChanged`.
- **Popup-Safe Onboarding**: Actions that steal focus or fail inside transient popups—**Import JSON**, first-time mic/cam `NotAllowedError` permission prompts, BYOK LLM setup, and Firefox site-access grants—route to the full-tab `options.html` page. **Test Mic** and **Test Camera** are decoupled from live call `camera.enabled` state, and **Export JSON** defers `URL.revokeObjectURL()` for WebKit download safety.
- **Ergonomics & Polish**: Sticky preview/error visibility, `touch-action: none` on `#preview-canvas`, `pointercancel`/`lostpointercapture` + guarded `hasPointerCapture`, modifier-safe `R` shortcut (`!metaKey && !ctrlKey && !altKey`), `prefers-reduced-motion` applied only as an initial default (never overriding saved `false`), `.toFixed(2)` formatting on `step="0.05"` sliders, visually disabled dependent controls, WCAG AA toolbar badge contrast (`#0b0d12` text on `#22d3ee`), `Shader Gain` labeling clarity, and `"pagehide"` teardown clearing timers and stopping `cameraCapture`.

---

## 7. Security, Privacy, Accessibility & Verification

### Security & Privacy Compliance
- **CSP**: `script-src 'self'; object-src 'none'; base-uri 'none'` — zero `eval()`, `new Function()`, `document.write()`, inline `<script>`, or remote scripts/styles. Custom GLSL compiles strictly through WebGL2 (`gl.shaderSource` / `gl.compileShader`).
- **Optional LLM Data Flow**: Built-in Voice Orb, Singularity, and Sonic Horizon modes make zero network requests. Optional Custom AI mode sends only the user's text description (and compiler log on repair) directly from `background.js` to the user-configured LLM endpoint—never camera frames, microphone audio, cookies, DOM content, or call metadata.
- **Policy Docs**: [`store/PRIVACY_POLICY.md`](./store/PRIVACY_POLICY.md), `store/privacy-policy.html`, and [`store/STORE_LISTING.md`](./store/STORE_LISTING.md).

### Accessibility (WCAG 2.2 AA)
- **Screen Readers**: Semantic landmarks, skip link, WAI-ARIA `tablist`/`tab`/`tabpanel`, `aria-pressed` toggles, dynamic `aria-valuetext`, `role="alert"` errors, polite live announcements.
- **Speech Recognition**: Visible labels match accessible names (WCAG 2.5.3), inactive panels use native `hidden`, toggleable single-key shortcuts (`src/pwa/index.html`).
- **Magnifiers, Contrast & Motion**: Fluid reflow layout, relative `rem` units, ≥ 24×24px targets, > 10:1 primary text contrast, `#fde047` `:focus-visible` outlines, `@media (forced-colors: active)` support, Pause/Resume, and Reduce Motion.

### Build, Run & Verification Commands
Generated build outputs (`extension/lib/`, `extension/page-bridge.js`, `extension/icons/`, `src/pwa/icons/`, `dist/`, `safari/`, `store/assets/`) are gitignored and not committed. Run `./build.sh` once after cloning before running tests or loading `extension/` unpacked.

```bash
# Run standalone web app locally (http://localhost:8123/)
./run.sh

# Build offline PWA and all extension targets
./build.sh

# Build offline PWA bundle only (src/pwa/icons/, dist/pwa/ with stamped dist/pwa/sw.js)
./build-pwa.sh

# Build browser extension targets (cws, firefox, safari)
./build-extension.sh
./build-extension.sh extension        # Unpacked Chrome/Edge/Brave/Arc (extension/)
./build-extension.sh cws              # Chrome Web Store ZIP + audit + assets (dist/cws/)
./build-extension.sh firefox --lint   # Firefox 140+ .xpi + audit (+ optional web-ext lint)
./build-extension.sh safari           # Safari bundle + Xcode project (add --no-xcode or --safari-app)

# Format, lint, type-check, and run all 38 Deno test suites
./format.sh --check
deno lint
./test.sh --check                     # Runs deno check + deno test --allow-read

# Enable opt-in pre-push hook matching .github/workflows/pr-checks.yml
./setup-hooks.sh
```

### Release Verification Checklist
1. **Automated Gates**: `./format.sh --check`, `deno lint`, `deno check`, and all 38 Deno test suites (`./test.sh`) pass with 0 failures (matching macOS `.github/workflows/pr-checks.yml`); `auditExtensionForCws` (including broad static match rejection) and `auditExtensionForFirefox` pass with SHA-256 checksums matching `release-manifest.json`.
2. **Isolation & Bundle Hygiene**: `extension/page-bridge.js` excludes `src/llm/*` and `src/audio-capture.js`; API keys and custom call sites never appear in `storage.sync` or exported JSON; tracked `src/pwa/sw.js` stays unchanged by builds; `dist/` outputs exclude `tests/`, `.git/`, and `.DS_Store`.
3. **Live Browser Checks (Chrome, Firefox, Safari)**:
   - Built-in 13 call-site patterns plus on-demand **Enable on `<host>`** → **Reload Tab** and **Setup & Privacy → Custom Call Sites** removal/revocation.
   - Replace Default Camera and Virtual Device Only modes on HTTPS WebRTC call pages (plus `http://localhost`).
   - Live `ON -> OFF`, `ON -> OFF -> ON`, and `OFF -> ON` toggling without page refresh; `devicechange` updates call device pickers; external call-app mute is preserved.
   - True **Pause / Resume** live-feed freeze across shaders, camera layers (with Privacy Blur toggle while frozen), and raw webcam passthrough (`"FROZEN"` vs `"OFF"` badges).
   - Voice Orb silence dimming, `AudioContext` recovery after autoplay block or Safari `"interrupted"`, and background-tab keep-alive.
   - Camera Layer with Privacy Blur on (confirming blur cannot be bypassed even by custom shaders sampling `u_cameraTex`) and immediate webcam LED teardown when disabled.
   - Custom AI two-stage refinement/generation/repair surviving popup close/reopen, atomic hot-swap, single-shader-layer replacement (no stacked shaders or sandbox double-interception), and `webglcontextlost` fallback to Voice Orb.
   - Unthrottled slider drags without `storage.sync` reversion, full-tab `options.html` onboarding, and inline two-step Reset Defaults in Firefox popups.
