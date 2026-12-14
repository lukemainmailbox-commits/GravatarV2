# WebGL2 Audio-Reactive GLSL Shaders

A zero-build, browser-native suite of **5 interactive WebGL2 (GLSL ES 3.00) fragment shaders** with real-time device audio sampling, optional live camera layer compositing, FFT + waveform GPU streaming, fullscreen mode, and WCAG 2.2 AA accessibility support.

---

## Shaders Included

| Key | Hash | Shader | Description & Audio Reactivity | Controls |
| --- | --- | --- | --- | --- |
| `1` | `#mandelbulb` | **3D Mandelbulb** | Raymarched 3D fractal distance estimator. Bass & onsets morph fractal power and camera breathing; FFT drives spectral orbit-trap shimmer and a background spectrum halo. | Power, Iterations, Palette, Auto-orbit, Sound, Camera, Reset View |
| `2` | `#techno` | **Techno Tunnel** | Brutalist octagonal neon cyber-tunnel with volumetric laser rings & hexagonal portals. 3D FFT-mapped tunnel ribs, waveform-rippled portals, and onset-triggered FOV punch & chromatic dispersion (falls back to synthetic BPM when audio is off). | BPM, Intensity, Palette, Sound, Camera, Tap BPM (`Space`) |
| `3` | `#horizon` | **Sonic Horizon** | Raymarched retro-futuristic wireframe canyon & sliced sunset (plus a **Midnight Moon** nighttime variant with a full lunar disc and dense starfield). Live FFT sculpts towering mountain ridges while the time-domain waveform glows across the horizon and solar/lunar ring. | Speed, Peaks, Palette, Sound, Camera, Reset View |
| `4` | `#singularity` | **Singularity** | Relativistic black hole with curved-spacetime gravitational lensing, warped starfield, and Doppler-beamed accretion disk. FFT maps radially across plasma filaments; live waveform ripples the photon/Einstein ring. | Spin, Gravity, Palette, Sound, Camera, Reset View |
| `5` | `#voice` | **Voice Orb** | Calm, studio-lit 3D liquid glass sphere tuned for voice calls & podcasts. Emphasizes human speech frequencies (`mid` + `rms` + waveform) with concentric voice rings, and **smoothly dims into a low-lit standby glow during silence** (only while live audio is recording). | Fluidity, Glow, Palette, Sound, Camera, Reset View |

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

For a complete step-by-step setup guide covering local execution, test extension sideloading, and production extension installation, see [INSTALL.md](./INSTALL.md).

Because the app uses native browser ES modules (`<script type="module">`), opening `index.html` directly with `file://` will be blocked by browser CORS restrictions. Serving the folder over `http://localhost` (or `http://127.0.0.1`) also provides the **secure context** browsers require for microphone, tab audio, and webcam permissions.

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

You can also open a specific shader directly via its URL hash (`#mandelbulb`, `#techno`, `#horizon`, `#singularity`, `#voice`):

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
| `1` – `5` | Switch between the 5 shaders |
| `F` or **Fullscreen** button | Toggle fullscreen mode (dynamic WebGL2 viewport resize; `Esc` or `F` to exit) |
| `P` or **Pause** button | Pause / resume shader animation |
| `Space` | Tap BPM (when **Techno Tunnel** is active) |
| `ArrowLeft` / `ArrowRight` / `Home` / `End` | Navigate shader tabs when focus is inside the tablist |
| Canvas drag / focus + `Arrow` keys | Orbit, steer, or look around (`Shift + Arrow` for larger steps) |
| Mouse wheel / focus + `+` or `-` | Zoom, adjust warp speed, or adjust camera altitude |
| Double-click canvas / `R` / **Reset View** | Reset camera to default view |
| **Single-key shortcuts** checkbox | Disable single-character shortcuts (`1`–`5`, `F`, `P`, `Space`) for speech recognition users |

---

## Accessibility (WCAG 2.2 AA)

Built to align with **WCAG 2.2 AA** and the [GOV.UK Service Manual assistive technology guidance](https://www.gov.uk/service-manual/technology/testing-with-assistive-technologies#which-assistive-technologies-to-test-with):

- **Screen Readers (JAWS, NVDA, VoiceOver, TalkBack)**: Semantic landmarks (`<header>`, `<main>`, `<section>`, `<footer>`), skip link, WAI-ARIA `tablist`/`tab`/`tabpanel` with roving `tabindex`, `aria-pressed` toggles, dynamic slider `aria-valuetext`, `role="alert"` errors, and polite live announcements (`#audio-status`, `#sr-announce`).
- **Speech Recognition (Dragon NaturallySpeaking)**: Visible labels match accessible names (WCAG 2.5.3), inactive panels are removed with native `hidden`, and single-key shortcuts can be disabled with one click (WCAG 2.1.4).
- **Magnifiers & 400% Reflow (ZoomText, SuperNova, Mobile)**: Fluid `max-width: 800px` layout with `flex-wrap`, responsive `4:3` canvas resizing, relative `rem` typography, and ≥ 24×24px interactive targets.
- **High Contrast & Forced Colors**: High-contrast text (> 10:1) and control borders (≥ 3.6:1), vivid `#fde047` `:focus-visible` outlines, and full `@media (forced-colors: active)` system-color support.
- **Motion & Photosensitivity**: **Pause / Resume** control, **Reduce Motion** toggle (auto-enabled from `prefers-reduced-motion: reduce`), calm default selection under reduced motion, and damped Techno Tunnel strobe intensity.

---

## Project Structure

```text
.
├── index.html                  # UI, CSS, 5 GLSL ES 3.00 fragment shaders, camera compositor, and app wiring
├── src/
│   ├── audio-analysis.js       # Hz-accurate band energy, RMS, smoothing, onset detection, texture packing
│   ├── audio-capture.js        # Dependency-injected Mic/Input & Device/Tab Web Audio capture controller
│   ├── audio-gpu.js            # WebGL2 512x2 R8 texture helpers & per-frame shader uniform builder
│   ├── camera-capture.js       # Dependency-injected optional webcam capture controller & device picker
│   └── camera-gpu.js           # WebGL2 camera texture, offscreen shader layer FBO, & compositing state builder
└── tests/
    ├── accessibility.test.js   # WCAG 2.2 AA & GOV.UK assistive technology contract tests
    ├── audio-analysis.test.js  # Unit tests for DSP, envelopes, onset detection, and texture packing
    ├── audio-capture.test.js   # Unit tests for capture constraints, device picker, fallback, and cleanup
    ├── audio-gpu.test.js       # Unit tests for WebGL2 texture upload and live/synthetic/per-shader state
    ├── camera-capture.test.js  # Unit tests for optional camera capture, frame readiness, errors, and cleanup
    ├── camera-gpu.test.js      # Unit tests for camera texture upload, FBO resizing, and compositing gating
    └── shader-contract.test.js # Static contract tests for DOM, GLSL uniforms, camera compositor, and fullscreen
```

---

## Browser Extension (Personal Video Call Avatar)

The **Voice Orb** and **Singularity** shaders are packaged as a Chrome Web Store–ready **Manifest V3 browser extension** in [`extension/`](./extension/) so you can take them into any browser video call (Google Meet, Zoom Web, Microsoft Teams Web, Discord Web, Slack Huddles, Jitsi) as your personal outgoing video & audio avatar.

- **Architecture & Setup Guide**: See [AVATAR_EXTENSION.md](./AVATAR_EXTENSION.md).
- **Safari Web Extension & Xcode App**: See [SAFARI_EXTENSION.md](./SAFARI_EXTENSION.md).
- **Store Listing & Privacy Policy**: See [store/STORE_LISTING.md](./store/STORE_LISTING.md) and [store/PRIVACY_POLICY.md](./store/PRIVACY_POLICY.md).
- **Rebuild Extension Bundle**:
  ```bash
  deno run --allow-read --allow-write scripts/build-extension.js
  ```
- **Package for Chrome Web Store**:
  ```bash
  deno run --allow-read --allow-write scripts/package-cws.js
  ```
  Generates store graphics in `store/assets/` and the audited upload archive [`dist/cws/shader-avatar-cws-v1.0.0.zip`](./dist/cws/shader-avatar-cws-v1.0.0.zip).
- **Build Safari Web Extension & Xcode Project**:
  ```bash
  deno run --allow-read --allow-write --allow-run scripts/build-safari.js
  ```
  Generates `dist/safari/web-extension/` and the macOS/iOS Swift project in `safari/Shader Avatar/`.
- **Install Unpacked**: Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the `extension/` folder.

---

## Testing & Documentation

Requires [Deno](https://deno.com/) (zero external dependencies or build steps):

```bash
# Run the full unit and contract test suite (42 tests)
deno test --allow-read

# Type-check JSDoc annotations across src/
deno check src/audio-analysis.js src/audio-capture.js src/audio-gpu.js src/camera-capture.js src/camera-gpu.js

# Inspect generated JSDoc API reference
deno doc src/audio-analysis.js src/audio-capture.js src/audio-gpu.js src/camera-capture.js src/camera-gpu.js
```
