# Browser Extension — Display Site Feature Parity Plan

## Goal

Update the Shader Avatar browser extension (`extension/`, shared `src/` modules, and Chrome/Firefox/Safari build targets) so every interactive option currently available on the display site (`index.html`)—**Sonic Horizon** shader with Speed, Peaks, 5 Palettes (including Midnight Moon), and steer/altitude controls; per-shader **Sound** and **Camera** toggles; **Pause / Resume** animation; **24-bar FFT spectrum meter** and **beat pulse indicator**; **Device / Tab audio** preview; **Fullscreen** preview (with full-tab `popup.html?standalone=1` fallback); **double-click reset**; and **single-key shortcuts (`1`–`4`, `P`, `F`)** with an opt-out toggle—is available to extension users. Keep Custom AI, privacy-safe defaults (`camera.enabled: false`, `camera.blur: true`, default shader `"voice"`), WCAG 2.2 AA accessibility, zero external dependencies, and CWS/Firefox AMO/Safari compliance intact.

## Scope

### In Scope

- **Single-source-of-truth Sonic Horizon shader**: Extract `HORIZON_FRAGMENT_SHADER` and `DEFAULT_HORIZON_CAMERA` (`{ x: 0, y: 0, altitude: 1.55 }`) from `index.html` into `src/shaders/avatar-shaders.js`, add `"horizon"` to `AVATAR_SHADER_IDS` (`["voice", "singularity", "horizon", "custom"]`) and `AVATAR_SHADER_META.horizon` (`speed: 0.2..2.5`, `peaks: 0.4..2.2`, `palette: 0..4` for `Synthwave Sunset`, `Cyber Teal`, `Solar Flare`, `Aurora Borealis`, `Midnight Moon (Night)`), and update `index.html` to import `HORIZON_FRAGMENT_SHADER` instead of duplicating inline `<script id="fs-horizon">`.
- **Settings schema (`src/avatar-settings.js`)**: Backwards-compatible extensions to `version: 1` `AvatarSettings`:
  - `paused: false` (freezes `simTime` while keeping the avatar active in calls; distinct from `enabled: false` raw webcam passthrough)
  - `shortcutsEnabled: true` (WCAG 2.1.4 opt-out for single-key shortcuts)
  - `horizon: { speed: 1.0, peaks: 1.0, palette: 0, audioReactive: true, cameraEnabled: true }`
  - Per-shader `audioReactive: true` and `cameraEnabled: true` booleans on `voice`, `singularity`, `horizon`, and `custom`
- **Engine & media bridge (`src/avatar-engine.js`, `src/avatar-media-bridge.js`)**:
  - Compile `programs.horizon` and bind all 12 `uHorizon` uniforms (`u_resolution`, `u_time`, `u_audio`, `u_beatPulse`, `u_audioActive`, `u_audioReact`, `u_audioTex`, `u_steer`, `u_speed`, `u_peaks`, `u_altitude`, `u_palette`).
  - Implement `horizonCam`/`horizonTarget` drag steering (`x ∈ [-1.0, 1.0]`, `y ∈ [-0.55, 0.65]`), idle spring-back (`1 - Math.exp(-1.8 * dt)`), altitude zoom (`[0.75, 3.6]` via `zoomBy(factor)`), `resetCamera()`, and optional `setDragging(active)`.
  - Apply `settings.paused` (`motionScale = settings.paused ? 0 : settings.reducedMotion ? 0.22 : 1.0`) while still passing `rawDt` to `analyzer.update()`.
  - Gate audio reactivity on `settings.audio.reactive && activeShaderSettings.audioReactive` and camera compositing on `(settings.camera.enabled || previewCameraActive) && activeShaderSettings.cameraEnabled`, calling `clearCameraTexture(gl, cameraTex)` when off or opted out.
  - Expose `beatPulse` on `getStats()` for the popup beat indicator; delete `programs.horizon` in `dispose()`.
  - Update `VIRTUAL_CAMERA_LABEL` in `src/avatar-media-bridge.js` to `"Shader Avatar Camera"` and keep `needsPhysicalCamera()` tied to `!settings.enabled || settings.camera.enabled` (so opting an individual shader out of camera skips compositing cleanly without re-prompting or webcam flicker) while reporting accurate `audioReactiveRunning` when per-shader `audioReactive` is `false`.
- **Popup & Options UI (`extension/popup.html`, `extension/popup.css`, `extension/options.html`, `extension/options.js`, `src/extension/popup-controller.js`)**:
  - 4-tab layout (`#tab-voice`, `#tab-singularity`, `#tab-horizon`, `#tab-custom`) using a 2×2 grid (`.tablist { grid-template-columns: repeat(2, 1fr); }`) so all 4 full names fit cleanly at `380px` width and 200% zoom, with 4-tab roving keyboard navigation (`ArrowLeft`, `ArrowRight`, `ArrowUp`, `ArrowDown`, `Home`, `End`).
  - `#panel-horizon` with `#horizon-palette` (5 options including `Midnight Moon (Night)`), `#horizon-speed`, `#horizon-peaks`, and per-shader **Sound** (`#<shader>-audio-toggle`, `data-audio-toggle`) and **Camera** (`#<shader>-camera-toggle`, `data-camera-toggle`) checkboxes in all 4 panels (`voice`, `singularity`, `horizon`, `custom`).
  - Header `#beat-dot` indicator (hidden under `reducedMotion` or inactive audio), `#pause-btn` (`Pause`/`Resume`, `aria-pressed`), `#fullscreen-btn` + `#fs-exit-btn` (uses Fullscreen API in standalone tab `popup.html?standalone=1`, and opens `popup.html?standalone=1` from a transient action popup where browsers block/dismiss popups on fullscreen).
  - `#test-tab-audio-btn` (`Device / Tab` via `createAudioCaptureController.startTab()` in standalone tab, routing to `popup.html?standalone=1#tab-audio` from an action popup so the `getDisplayMedia` picker does not dismiss the popup).
  - `#audio-gain` `step="0.05"` alignment with the display site; 24-bar FFT spectrum `<canvas id="audio-meter">` alongside `#audio-level-meter` (keeping ARIA `progressbar`); canvas `dblclick` view reset; and `#shortcuts-toggle` gating window single-key shortcuts (`1`–`4`, `P`, `F`) outside `INPUT`/`SELECT`/`TEXTAREA` and modifier keys.
  - `extension/options.html` & `extension/options.js`: add `<option value="horizon">Sonic Horizon</option>` to `#options-shader`, add `#options-paused` (`Pause Animation`) checkbox, add an **Open Full-Tab Preview** button (`popup.html?standalone=1`), and update Quick Start and status labels.
- **Manifests, Builds, Tests & Docs**:
  - Update `extension/manifest.json` `name` (≤ 75 chars, e.g., `"Shader Avatar — Voice Orb, Singularity, Horizon & Custom"`) and `description` (≤ 132 chars, e.g., `"Apply live audio-reactive Voice Orb, Singularity, Sonic Horizon, or custom AI GLSL shaders to browser video and audio calls."`).
  - Rebuild all extension targets (`./build-extension.sh` → `extension/`, `dist/cws/`, `dist/firefox/`, `dist/safari/`, `safari/`) and refresh the PWA bundle (`./build-pwa.sh` → `sw.js`, `dist/pwa/`) because `index.html` and `src/shaders/avatar-shaders.js` are shared.
  - Update and expand Deno unit, contract, and packaging tests and sync docs (`README.md`, `INSTALL.md`, `PRODUCT_VISION.md`, `store/STORE_LISTING.md`).

### Out of Scope

- PWA-only lifecycle features (`Install App`, `Reload to update`, `Offline ready` badge, `manifest.webmanifest`, `sw.js` offline caching—extensions are already installed locally).
- Weakening the extension's privacy-safe defaults (`camera.enabled` stays `false`, `camera.blur` stays `true`, default `shader` stays `"voice"`).
- Injecting **Device / Tab** (`getDisplayMedia`) audio into outgoing WebRTC call microphones (outgoing call audio stays microphone-only via `AvatarAudioPipeline`; Device / Tab audio is strictly for popup/standalone live preview testing).
- Adding external npm/bundler dependencies or Tier 3 OS virtual camera drivers (`CMIOExtension`).

---

## Feature Parity Matrix

| Feature | Display Site (`index.html`) | Current Extension | Planned Extension |
| --- | --- | --- | --- |
| **Sonic Horizon** shader (Speed, Peaks, 5 Palettes incl. Midnight Moon, steer/altitude) | Yes (`#tab-horizon`, `#fs-horizon`) | No | Yes (`#tab-horizon`, `HORIZON_FRAGMENT_SHADER`, `programs.horizon`) |
| **Singularity** shader (Spin, Gravity, 4 Palettes, orbit/zoom) | Yes | Yes | Yes |
| **Voice Orb** shader (Fluidity, Glow, 4 Palettes, silence dimming) | Yes | Yes | Yes |
| **Custom AI** shader (prompt, presets, auto-repair, GLSL editor) | Separate parity plan | Yes | Yes |
| Per-shader **Sound** toggle (`data-audio-toggle`) | Yes (all shaders) | Global `#audio-reactive` only | Global + per-shader (`voice`, `singularity`, `horizon`, `custom`) |
| Per-shader **Camera** toggle (`data-camera-toggle`) | Yes (all shaders) | Global `#cam-enabled` only | Global + per-shader (`voice`, `singularity`, `horizon`, `custom`) |
| **Pause / Resume** animation | Yes (`#pause-btn`, key `P`) | No (only `Avatar On/Off` passthrough) | Yes (`#pause-btn`, `settings.paused`, key `P`, distinct from `Avatar Off`) |
| **Reduce Motion** | Yes (`#motion-btn`) | Yes (`#motion-btn`) | Yes (`#motion-btn`) |
| **Fullscreen** preview | Yes (`#fullscreen-btn`, `#fs-exit-btn`, key `F`) | No | Yes (Fullscreen API in standalone tab; pop-out to `popup.html?standalone=1` from action popup) |
| **24-bar FFT spectrum meter** | Yes (`<canvas id="audio-meter">`) | Linear `#audio-level-meter` only | Both `<canvas id="audio-meter">` and ARIA `progressbar` `#audio-level-meter` |
| **Beat pulse indicator** | Yes (`#beat-dot`) | No | Yes (`#beat-dot` driven by `engine.getStats().beatPulse`, hidden when reduced-motion/inactive) |
| **Device / Tab audio** preview | Yes (`#tab-audio-btn`, `getDisplayMedia`) | Mic test only (`#test-mic-btn`) | `#test-tab-audio-btn` (runs `startTab()` in standalone tab; routes from action popup to `popup.html?standalone=1#tab-audio`) |
| **Gain slider granularity** | `0.2`–`3.0`, `step="0.05"` | `0.2`–`3.0`, `step="0.1"` | `0.2`–`3.0`, `step="0.05"` |
| **Canvas drag / wheel / keyboard / dblclick reset** | Drag, wheel, arrows, `+`/`-`, `R`, `dblclick` | Drag, wheel, arrows, `+`/`-`, `R` | Adds `dblclick` reset and Horizon steer/altitude/spring-back |
| **Single-key shortcuts & opt-out** | `1`–`3`, `F`, `P` + `#shortcuts-toggle` | None | `1`–`4`, `F`, `P` + `#shortcuts-toggle` (persisted in `settings.shortcutsEnabled`) |
| **Camera Mirror / Privacy Blur / 5 Blends / Opacity / Device** | Yes (`#camera-bar`) | Yes (`camera.enabled: false`, `blur: true`) | Yes (defaults preserved) |

---

## Ordered Implementation Steps

### Step 1: Extract `HORIZON_FRAGMENT_SHADER` & `DEFAULT_HORIZON_CAMERA`
- **Files**: `src/shaders/avatar-shaders.js`, `index.html`, `tests/shader-contract.test.js`
- Move the GLSL ES 3.00 source of `<script id="fs-horizon">` from `index.html` into `src/shaders/avatar-shaders.js` as exported `HORIZON_FRAGMENT_SHADER`.
- Export `DEFAULT_HORIZON_CAMERA = Object.freeze({ x: 0, y: 0, altitude: 1.55 })`.
- Update `AVATAR_SHADER_IDS` to `Object.freeze(["voice", "singularity", "horizon", "custom"])`.
- Add `AVATAR_SHADER_META.horizon` with palettes `["Synthwave Sunset", "Cyber Teal", "Solar Flare", "Aurora Borealis", "Midnight Moon (Night)"]` and parameter bounds:
  - `speed`: `{ min: 0.2, max: 2.5, step: 0.05, default: 1.0 }`
  - `peaks`: `{ min: 0.4, max: 2.2, step: 0.05, default: 1.0 }`
  - `palette`: `{ min: 0, max: 4, default: 0 }`
- Update `index.html` to remove the inline `<script id="fs-horizon">` tag, import `HORIZON_FRAGMENT_SHADER` from `./src/shaders/avatar-shaders.js`, and compile `programs.horizon` with `HORIZON_FRAGMENT_SHADER`.
- Update `tests/shader-contract.test.js` to import `HORIZON_FRAGMENT_SHADER` and register `"fs-horizon": HORIZON_FRAGMENT_SHADER` in `EXTRACTED_SHADERS`.

### Step 2: Extend Settings Schema (`src/avatar-settings.js`)
- **Files**: `src/avatar-settings.js`, `tests/avatar-settings.test.js`
- Update `AvatarShaderId` typedef to `"voice" | "singularity" | "horizon" | "custom"`.
- Add top-level defaults to `DEFAULT_AVATAR_SETTINGS`:
  - `paused: false`
  - `shortcutsEnabled: true`
  - `horizon: Object.freeze({ speed: 1.0, peaks: 1.0, palette: 0, audioReactive: true, cameraEnabled: true })`
- Add per-shader booleans (defaulting to `true`) to `voice`, `singularity`, `horizon`, and `custom`:
  - `audioReactive: true`
  - `cameraEnabled: true`
- Update `sanitizeAvatarSettings()` and `mergeAvatarSettings()` to clamp `horizon.speed` (`0.2..2.5`), `horizon.peaks` (`0.4..2.2`), and `horizon.palette` (`0..4`), coerce booleans safely, preserve backwards compatibility with legacy stored/exported JSON missing the new fields, and keep `shaderAvatarSettings` compact (well under the 8,192-byte `storage.sync` per-item limit).
- Add happy-path and sad-path unit tests in `tests/avatar-settings.test.js` (defaults, clamping, invalid enums/types, nested merges without clobbering siblings, legacy JSON import without `horizon`/`paused`/`shortcutsEnabled`, and JSON round-trip).

### Step 3: Add Sonic Horizon, Pause, Per-Shader Gating & Beat Stats to Engine & Media Bridge
- **Files**: `src/avatar-engine.js`, `src/avatar-media-bridge.js`, `tests/avatar-engine.test.js`, `tests/avatar-media-bridge.test.js`
- **`src/avatar-engine.js`**:
  - Import `HORIZON_FRAGMENT_SHADER` and `DEFAULT_HORIZON_CAMERA` from `./shaders/avatar-shaders.js`.
  - Compile `programs.horizon` alongside existing programs and look up all 12 `uHorizon` uniform locations (`u_resolution`, `u_time`, `u_audio`, `u_beatPulse`, `u_audioActive`, `u_audioReact`, `u_audioTex`, `u_steer`, `u_speed`, `u_peaks`, `u_altitude`, `u_palette`).
  - Maintain `horizonCam` and `horizonTarget` initialized from `DEFAULT_HORIZON_CAMERA`.
  - Add optional `setDragging(active)` (used by popup pointer drag handlers so Horizon spring-back does not fight active drags).
  - Support `horizon` in:
    - `orbitBy(dx, dy)`: clamp `horizonTarget.x` to `[-1.0, 1.0]` (`+ dx * 0.005`) and `horizonTarget.y` to `[-0.55, 0.65]` (`- dy * 0.005`).
    - `zoomBy(factor)`: adjust `horizonTarget.altitude` clamped to `[0.75, 3.6]` (converting multiplicative zoom smoothly into altitude offset or scaling).
    - `resetCamera(allShaders)`: reset `horizonTarget` to `DEFAULT_HORIZON_CAMERA`.
    - `renderFrame(now)`: when `settings.shader === "horizon"` and `!userDragging`, spring `horizonTarget.x`/`y` back toward `0` with `1.0 - Math.exp(-1.8 * dt)`, smooth `horizonCam`, and bind all 12 uniforms.
  - Apply `settings.paused`: compute `motionScale = settings.paused ? 0 : settings.reducedMotion ? 0.22 : 1.0` while continuing to pass `rawDt` (not scaled `dt`) to `analyzer.update(...)`.
  - Gate live audio reactivity on `settings.audio.reactive && activeShaderAudioEnabled`, where `activeShaderAudioEnabled = settings[settings.shader]?.audioReactive ?? true`.
  - Gate camera compositing on `settings.camera.enabled && activeShaderCameraEnabled && Boolean(cameraVideo)`, where `activeShaderCameraEnabled = settings[settings.shader]?.cameraEnabled ?? true`, calling `clearCameraTexture(gl, cameraTex)` whenever camera pixels are no longer active (off or opted out by the active shader).
  - Track the latest frame `beatPulse` (`Math.max(frameAudio.audio[0], frameAudio.beatPulse)` or `frameAudio.beatPulse`) and expose `beatPulse` in `getStats()`.
  - Delete `programs.horizon` in `dispose()`.
- **`src/avatar-media-bridge.js`**:
  - Update `VIRTUAL_CAMERA_LABEL` to `"Shader Avatar Camera"`.
  - Keep `needsPhysicalCamera()` tied to `Boolean(videoSessions.size > 0 && (!settings.enabled || settings.camera.enabled))` so switching to a shader with `cameraEnabled: false` skips GPU compositing without tearing down/re-prompting the physical webcam stream.
  - Report accurate `audioReactiveRunning` in `getStatus()` by factoring in the active shader's `audioReactive` flag (`settings[settings.shader]?.audioReactive !== false`).
- **Tests**:
  - Expand `tests/avatar-engine.test.js` for `horizon` program compilation/uniform binding/disposal, steering clamps & spring-back, altitude zoom, `resetCamera`, `settings.paused` freezing `simTime` while passing `rawDt` to `analyzer.update`, per-shader `audioReactive` and `cameraEnabled` gating (including `clearCameraTexture`), and `getStats().beatPulse`.
  - Expand `tests/avatar-media-bridge.test.js` for updated `VIRTUAL_CAMERA_LABEL`, `needsPhysicalCamera()` stability across per-shader `cameraEnabled: false`, and accurate `audioReactiveRunning` reporting.

### Step 4: Update Popup & Options UI and Controller
- **Files**: `extension/popup.html`, `extension/popup.css`, `src/extension/popup-controller.js`, `extension/options.html`, `extension/options.js`, `tests/popup-controller.test.js`, `tests/extension-package.test.js`, `tests/firefox-extension.test.js`
- **`extension/popup.html` & `extension/popup.css`**:
  - Add `#beat-dot` (`aria-hidden="true"`), `#pause-btn` (`aria-pressed="false"`, title `Pause or resume animation (P)`), and `#fullscreen-btn` (`aria-pressed="false"`, visible text `Fullscreen`, title `Toggle fullscreen (F)`) in the header/preview controls, plus `#fs-exit-btn` inside `#preview-frame` for fullscreen exit.
  - Switch `.tablist` to a 2×2 grid (`grid-template-columns: repeat(2, 1fr);`) and add `#tab-horizon` (`role="tab"`, `aria-controls="panel-horizon"`, `data-shader="horizon"`, label `Sonic Horizon`).
  - Add `<section id="panel-horizon" class="panel hidden" role="tabpanel" aria-labelledby="tab-horizon" tabindex="0" hidden>` with:
    - `#horizon-palette` (5 options: `Synthwave Sunset`, `Cyber Teal`, `Solar Flare`, `Aurora Borealis`, `Midnight Moon (Night)`)
    - `#horizon-speed` (`0.2`–`2.5`, `step="0.05"`) + `#horizon-speed-val`
    - `#horizon-peaks` (`0.4`–`2.2`, `step="0.05"`) + `#horizon-peaks-val`
  - Add per-shader **Sound** (`#<shader>-audio-toggle`, `data-audio-toggle="<shader>"`) and **Camera** (`#<shader>-camera-toggle`, `data-camera-toggle="<shader>"`) checkboxes to all 4 panels (`voice`, `singularity`, `horizon`, `custom`).
  - Add `#test-tab-audio-btn` (`Device / Tab`, `aria-pressed="false"`) in `.preview-actions`.
  - Change `#audio-gain` to `step="0.05"`.
  - Add `<canvas id="audio-meter" width="140" height="24" aria-hidden="true"></canvas>` alongside the existing `#audio-level-meter` (`role="progressbar"`).
  - Add `#shortcuts-toggle` checkbox with label `Single-key shortcuts (1–4, F, P)`.
  - Ensure all new `<input>`, `<select>`, and `<textarea>` elements have associated `<label for="...">` or `aria-label`, and include new styles in `:focus-visible`, `@media (forced-colors: active)`, `@media (prefers-reduced-motion: reduce)`, and fullscreen `.preview-frame:fullscreen` rules (without introducing any `.innerHTML =` or inline `<script>`).
- **`src/extension/popup-controller.js`**:
  - Import `createAudioCaptureController` from `../audio-capture.js` and `AUDIO_TEX_WIDTH` / `packAudioTextureData` from `../audio-analysis.js` (strictly in `popup-controller.js` / `LIB_FILES`, never in `page-bridge.js`).
  - Extend `deps` with optional `audioCaptureFactory` for deterministic testing.
  - Wire 4-tab selection and roving arrow-key/Home/End navigation across `voice`, `singularity`, `horizon`, `custom`.
  - Wire `#horizon-palette`, `#horizon-speed` (250ms debounced `input`, immediate `change`), `#horizon-peaks` (250ms debounced `input`, immediate `change`), and all 4 per-shader `Sound` and `Camera` checkboxes.
  - Wire `#pause-btn` (`settings.paused`), keeping `#enabled-btn` (`Avatar On` / `Avatar Off`) strictly separate for camera/mic passthrough and keeping `#preview-paused-badge` behavior intact when `!settings.enabled` (show `PAUSED` badge when `!settings.enabled || settings.paused`, or distinguish text cleanly without breaking existing `#enabled-btn` assertions).
  - Wire `#beat-dot` visibility and scale/opacity pulse in the stats loop using `engine.getStats().beatPulse` (hidden when `reducedMotion` or audio inactive/opted out).
  - Wire `#audio-meter` 24-bar FFT spectrum drawing on `<canvas id="audio-meter">` when live mic or tab audio is active, using `meterCtx.clearRect` / `fillRect` (no `.innerHTML`).
  - Wire `#test-tab-audio-btn`: in standalone tab (`!isActionPopup`), start/stop `audioCapture.startTab()` (stopping any active `testAudioPipeline` first so mic and tab preview do not conflict) and bind `audioCapture.readSamples` to `engine.setAudioReader(...)`. In a transient action popup (`isActionPopup === true`), open `popup.html?standalone=1#tab-audio` via `openExtensionOptions` (or `tabs.create` / `window.open`) so the `getDisplayMedia` picker does not immediately dismiss the popup.
  - Wire `#fullscreen-btn` & `#fs-exit-btn`: in standalone tab (`!isActionPopup`), toggle Fullscreen API on `#preview-frame` with `fullscreenchange`/`webkitfullscreenchange` listener syncing `aria-pressed` and resizing the preview canvas. In an action popup (`isActionPopup === true`), open `popup.html?standalone=1` in a full tab.
  - Wire `dblclick` on `#preview-canvas` to `engine.resetCamera()`.
  - Call `engine.setDragging?.(true/false)` on pointer drag start/end.
  - Wire `#shortcuts-toggle` (`settings.shortcutsEnabled`) and window `keydown` handler for `1` (`voice`), `2` (`singularity`), `3` (`horizon`), `4` (`custom`), `p`/`P` (toggle pause), and `f`/`F` (toggle fullscreen / standalone tab), ignoring events when `!settings.shortcutsEnabled`, modifier keys (`metaKey`/`ctrlKey`/`altKey`) are held, or `e.target.tagName` is `INPUT`, `SELECT`, or `TEXTAREA`.
  - Clean up `audioCapture.destroy()`, `fullscreenchange` listener, and `keydown` listener in `cleanup()`.
- **`extension/options.html` & `extension/options.js`**:
  - Add `<option value="horizon">Sonic Horizon</option>` to `#options-shader`.
  - Add `#options-paused` (`Pause Animation`) checkbox wired to `settings.paused`.
  - Add an **Open Full-Tab Preview** button linking/opening `popup.html?standalone=1` so users can easily reach Fullscreen and Device / Tab audio preview.
  - Update Quick Start copy and shader label formatting in `options.js` (and `popup-controller.js` `formatShaderLabel()`) to include **Sonic Horizon**.
- **Tests**:
  - Update `tests/popup-controller.test.js` mock DOM IDs and add tests for 4-tab cycling, Horizon controls & debounced slider saves, per-shader Sound/Camera toggles, `#pause-btn` vs `#enabled-btn`, `#fullscreen-btn` & `#test-tab-audio-btn` action-popup vs standalone-tab paths, `#beat-dot`, `#audio-meter`, `dblclick` reset, and `#shortcuts-toggle` + `1`–`4`/`P`/`F` shortcuts (including ignored input inside `INPUT`/`SELECT`/`TEXTAREA` and with modifiers).
  - Update `tests/extension-package.test.js` to assert `#tab-horizon`, `#panel-horizon`, per-shader toggles, `#pause-btn`, `#fullscreen-btn`, `#test-tab-audio-btn`, `#audio-meter`, `#beat-dot`, and `#shortcuts-toggle`, and keep verifying `extension/page-bridge.js` does NOT bundle `createAudioCaptureController` or `src/llm/*`.
  - Update `tests/firefox-extension.test.js` mock DOM IDs for `#options-paused` and open-preview button if queried during init.

### Step 5: Update Manifest & Rebuild All Targets
- **Files**: `extension/manifest.json`, rebuilt outputs under `extension/`, `dist/cws/`, `dist/firefox/`, `dist/safari/`, `safari/`, `sw.js`, `dist/pwa/`
- Update `extension/manifest.json`:
  - `name`: `"Shader Avatar — Voice Orb, Singularity, Horizon & Custom"` (56 / 75 chars)
  - `description`: `"Apply live audio-reactive Voice Orb, Singularity, Sonic Horizon, or custom AI GLSL shaders to browser video and audio calls."` (124 / 132 chars)
- Run `./build-extension.sh` to regenerate `extension/page-bridge.js`, sync `extension/lib/`, audit and package `dist/cws/`, `dist/firefox/`, `dist/safari/`, and regenerate `safari/` resources.
- Run `./build-pwa.sh` to re-stamp `sw.js` `CACHE_VERSION` and restage `dist/pwa/` after extracting `HORIZON_FRAGMENT_SHADER` from `index.html`.
- Confirm `tests/cws-package.test.js`, `tests/firefox-extension.test.js`, `tests/safari-extension.test.js`, and `tests/pwa-package.test.js` stay green when Luke runs them.

### Step 6: Sync Documentation
- **Files**: `README.md`, `INSTALL.md`, `PRODUCT_VISION.md`, `store/STORE_LISTING.md`
- Document **Sonic Horizon** (and Midnight Moon), per-shader Sound/Camera toggles, Pause/Resume, standalone full-tab preview (for Fullscreen & Device/Tab audio), 24-bar FFT spectrum meter, beat dot, and single-key shortcuts (`1`–`4`, `P`, `F`) across the extension docs.
- Update CWS store listing name, summary, description, and reviewer instructions in `store/STORE_LISTING.md` to match `extension/manifest.json`.

---

## Files / Areas Likely to Be Touched

- **Shared source (`src/`)**:
  - `src/shaders/avatar-shaders.js`
  - `src/avatar-settings.js`
  - `src/avatar-engine.js`
  - `src/avatar-media-bridge.js`
  - `src/extension/popup-controller.js`
- **Display site & extension UI**:
  - `index.html`
  - `extension/manifest.json`
  - `extension/popup.html`
  - `extension/popup.css`
  - `extension/options.html`
  - `extension/options.js`
- **Tests (`tests/`)**:
  - `tests/shader-contract.test.js`
  - `tests/avatar-settings.test.js`
  - `tests/avatar-engine.test.js`
  - `tests/avatar-media-bridge.test.js`
  - `tests/popup-controller.test.js`
  - `tests/extension-package.test.js`
  - `tests/cws-package.test.js`
  - `tests/firefox-extension.test.js`
  - `tests/safari-extension.test.js`
  - `tests/pwa-package.test.js`
- **Documentation**:
  - `README.md`
  - `INSTALL.md`
  - `PRODUCT_VISION.md`
  - `store/STORE_LISTING.md`
- **Rebuilt / generated outputs**:
  - `extension/page-bridge.js`, `extension/lib/*`
  - `sw.js`, `dist/pwa/*`
  - `dist/cws/*`, `dist/firefox/*`, `dist/safari/*`, `safari/*`

---

## Edge Cases, Risks & Pitfalls

1. **`extension/page-bridge.js` bundle hygiene**: `tests/extension-package.test.js` explicitly asserts `createAudioCaptureController` and `src/llm/*` are NOT bundled into `extension/page-bridge.js`. Keep `src/audio-capture.js` strictly in `LIB_FILES` and imported only by `src/extension/popup-controller.js`—never add it to `PAGE_BRIDGE_GRAPH` in `scripts/build-extension.js`.
2. **Firefox AMO static audit**: `scripts/build-firefox.js` rejects `.innerHTML =`, `eval()`, `new Function()`, `document.write()`, inline `<script>`, and remote URLs. Use DOM APIs (`replaceChildren()`, `textContent`, `createElement`) and canvas drawing (`clearRect`/`fillRect`) exclusively.
3. **Manifest character limits**: Both CWS and Firefox AMO enforce `manifest.name` ≤ 75 characters and `manifest.description` ≤ 132 characters. Verify exact string lengths when updating `extension/manifest.json`.
4. **Action popup dismissal on `getDisplayMedia()` and Fullscreen**: Browser toolbar popups close automatically when a screen/tab share picker opens or when entering fullscreen. When `isActionPopup` is `true`, route **Device / Tab** to `popup.html?standalone=1#tab-audio` and **Fullscreen** to `popup.html?standalone=1` via `openExtensionOptions`.
5. **Existing `#preview-paused-badge` test compatibility**: `tests/popup-controller.test.js` checks that toggling `#enabled-btn` sets `.is-paused` and shows `#preview-paused-badge` while keeping the preview `AvatarEngine` `enabled: true`. Preserve that contract when adding `#pause-btn` (`settings.paused`).
6. **Legacy JSON profiles & `storage.sync` quota**: Stored profiles and exported `.json` files created before this update will lack `horizon`, `paused`, `shortcutsEnabled`, and per-shader `audioReactive`/`cameraEnabled` flags. `sanitizeAvatarSettings()` must backfill defaults cleanly while keeping the serialized `shaderAvatarSettings` object well under the 8,192-byte `storage.sync` per-item cap.
7. **Shader contract tests & PWA cache stamp**: Once inline `<script id="fs-horizon">` is removed from `index.html`, `tests/shader-contract.test.js` must map `"fs-horizon": HORIZON_FRAGMENT_SHADER` in `EXTRACTED_SHADERS`, and `./build-pwa.sh` must be re-run so `sw.js` `CACHE_VERSION` and `dist/pwa/` stay valid.
8. **DSP timing under Pause & Reduce Motion**: `rawDt` (never `paused`/`reducedMotion`-scaled `dt`) must continue to be passed to `analyzer.update()` so audio envelopes remain responsive when resuming or adjusting motion settings.

---

## Verification

### Automated Tests & Type Check (for Luke to run manually)

- Focused suites:
  ```bash
  deno test --allow-read tests/shader-contract.test.js tests/avatar-settings.test.js tests/avatar-engine.test.js tests/avatar-media-bridge.test.js tests/popup-controller.test.js tests/extension-package.test.js tests/cws-package.test.js tests/firefox-extension.test.js tests/safari-extension.test.js tests/pwa-package.test.js
  ```
- Full test suite:
  ```bash
  deno test --allow-read
  ```
- JSDoc type check:
  ```bash
  deno check src/*.js src/shaders/*.js src/llm/*.js src/extension/*.js scripts/*.js
  ```

### Build Commands

```bash
./build-extension.sh    # Builds extension/, dist/cws/, dist/firefox/, dist/safari/, safari/
./build-pwa.sh          # Re-stamps sw.js CACHE_VERSION and restages dist/pwa/
# Or run both together:
./build.sh
```

### Manual Browser Verification Checklist (Chrome, Firefox, Safari)

1. Load the rebuilt extension in Chrome (`extension/`), Firefox (`dist/firefox/web-extension/manifest.json`), and Safari (`safari/Shader Avatar/`), and confirm the toolbar popup renders a clean 2×2 4-tab layout (**Voice Orb**, **Singularity**, **Sonic Horizon**, **Custom**) with no overflow or clipping at `380px` width or 200% zoom.
2. Select **Sonic Horizon**, switch through all 5 palettes (including **Midnight Moon (Night)**), adjust **Speed** and **Peaks**, drag to steer (verify spring-back on release), scroll or press `+`/`-` for altitude, and double-click the canvas or press `R` to reset.
3. Toggle **Pause / Resume** (`#pause-btn` and key `P`) and verify animation freezes while **Avatar On** stays active (distinct from **Avatar Off** raw webcam passthrough).
4. Toggle per-shader **Sound** and **Camera** checkboxes independently across all 4 shaders; confirm opting one shader out disables audio reactivity or camera compositing only for that shader, and confirm **Privacy Blur** remains enforced when camera is enabled.
5. Test **Test Mic** and verify both the 24-bar FFT spectrum `<canvas id="audio-meter">`, ARIA `#audio-level-meter`, and header `#beat-dot` (hidden when **Reduce Motion** is on or audio is inactive).
6. Click **Device / Tab** and **Fullscreen** from the toolbar popup and confirm they open `popup.html?standalone=1` cleanly; inside the standalone tab, verify **Device / Tab** (`getDisplayMedia`) audio capture and **Fullscreen** entry/exit (`F`, `Esc`, `#fs-exit-btn`) work properly.
7. Test single-key shortcuts (`1`–`4`, `P`, `F`) outside inputs, verify they are ignored inside `#custom-prompt` / `#custom-glsl-editor` / `<select>`, and verify unchecking `#shortcuts-toggle` disables them (WCAG 2.1.4).
8. Export a `.json` profile, reset defaults, import the profile (plus a legacy profile missing `horizon`/`paused`/`shortcutsEnabled`), and verify clean round-trip persistence.
9. Run a quick keyboard-only and Windows High Contrast (`forced-colors: active`) check across the popup, standalone preview, and `options.html`.
