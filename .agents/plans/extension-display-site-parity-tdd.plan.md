# Browser Extension — Display Site Feature Parity — TDD Implementation Plan

> Specification / architecture plan: [extension-display-site-parity.plan.md](./extension-display-site-parity.plan.md)

## Goal

Implement [extension-display-site-parity.plan.md](./extension-display-site-parity.plan.md) using strict **Red -> Green -> Refactor** Test-Driven Development across `extension/`, shared `src/` modules, `index.html`, and Chrome/Firefox/Safari/PWA build targets so the Shader Avatar browser extension achieves full display-site feature parity—**Sonic Horizon** (Speed, Peaks, 5 Palettes including Midnight Moon, steer/altitude), per-shader **Sound** and **Camera** toggles, **Pause / Resume** animation, **24-bar FFT spectrum meter**, **beat pulse indicator**, **Device / Tab** audio preview, **Fullscreen** preview (with standalone full-tab `popup.html?standalone=1` fallback), **double-click reset**, and single-key shortcuts (`1`–`4`, `P`, `F`) with an opt-out toggle—while keeping Custom AI, privacy-safe defaults (`camera.enabled: false`, `camera.blur: true`, default shader `"voice"`), WCAG 2.2 AA accessibility, zero external dependencies, and CWS/Firefox AMO/Safari compliance intact.

## Scope

### In Scope

- **Single-source-of-truth Sonic Horizon extraction** (`src/shaders/avatar-shaders.js`, `index.html`): extract `HORIZON_FRAGMENT_SHADER` and `DEFAULT_HORIZON_CAMERA` (`{ x: 0, y: 0, altitude: 1.55 }`) from `index.html`, add `"horizon"` to `AVATAR_SHADER_IDS` (`["voice", "singularity", "horizon", "custom"]`), define `AVATAR_SHADER_META.horizon` (`speed: 0.2..2.5`, `peaks: 0.4..2.2`, `palette: 0..4`), and remove the duplicate inline `<script id="fs-horizon">` from `index.html`.
- **Backwards-compatible settings schema extensions** (`src/avatar-settings.js`): extend `version: 1` `AvatarSettings` with `paused: false`, `shortcutsEnabled: true`, `horizon: { speed: 1.0, peaks: 1.0, palette: 0, audioReactive: true, cameraEnabled: true }`, and per-shader `audioReactive: true` and `cameraEnabled: true` booleans on `voice`, `singularity`, `horizon`, and `custom`.
- **Engine & media bridge support** (`src/avatar-engine.js`, `src/avatar-media-bridge.js`): compile `programs.horizon` with all 12 `uHorizon` uniforms; implement `horizonCam`/`horizonTarget` steering, idle spring-back (`1 - Math.exp(-1.8 * dt)`), altitude zoom (`[0.75, 3.6]`), `resetCamera()`, and `setDragging(active)`; apply `settings.paused` while continuing to pass `rawDt` to `analyzer.update()`; gate audio reactivity and camera compositing per shader (calling `clearCameraTexture(gl, cameraTex)` when off or opted out); expose `beatPulse` on `getStats()`; delete `programs.horizon` in `dispose()`; update `VIRTUAL_CAMERA_LABEL` to `"Shader Avatar Camera"`; preserve `needsPhysicalCamera()` stability; and report accurate `audioReactiveRunning`.
- **Popup & Options UI and controller** (`extension/popup.html`, `extension/popup.css`, `src/extension/popup-controller.js`, `extension/options.html`, `extension/options.js`):
  - 2×2 4-tab layout (`#tab-voice`, `#tab-singularity`, `#tab-horizon`, `#tab-custom`) with roving keyboard navigation (`ArrowLeft`, `ArrowRight`, `ArrowUp`, `ArrowDown`, `Home`, `End`).
  - `#panel-horizon` (`#horizon-palette` with 5 options including `Midnight Moon (Night)`, `#horizon-speed`, `#horizon-peaks`) and per-shader **Sound** (`#<shader>-audio-toggle`, `data-audio-toggle`) and **Camera** (`#<shader>-camera-toggle`, `data-camera-toggle`) checkboxes in all 4 panels.
  - Header `#beat-dot`, `#pause-btn` (`aria-pressed`), `#fullscreen-btn` + `#fs-exit-btn` (Fullscreen API in standalone tab; pop-out to `popup.html?standalone=1` from action popup).
  - `#test-tab-audio-btn` (runs `createAudioCaptureController.startTab()` in standalone tab; routes to `popup.html?standalone=1#tab-audio` from action popup).
  - `#audio-gain` `step="0.05"`, 24-bar FFT spectrum `<canvas id="audio-meter">` alongside ARIA `progressbar` `#audio-level-meter`, canvas `dblclick` reset, and `#shortcuts-toggle` gating window single-key shortcuts (`1`–`4`, `P`, `F`).
  - `extension/options.html` & `extension/options.js`: add `<option value="horizon">Sonic Horizon</option>` to `#options-shader`, add `#options-paused` (`Pause Animation`) checkbox, add an **Open Full-Tab Preview** button (`popup.html?standalone=1`), and update Quick Start and shader labels.
- **Manifests, builds, tests & docs**: update `extension/manifest.json` (`name` ≤ 75 chars, `description` ≤ 132 chars); rebuild via `./build-extension.sh` and `./build-pwa.sh`; expand deterministic Deno tests (`tests/shader-contract.test.js`, `tests/avatar-settings.test.js`, `tests/avatar-engine.test.js`, `tests/avatar-media-bridge.test.js`, `tests/popup-controller.test.js`, `tests/extension-package.test.js`, `tests/cws-package.test.js`, `tests/firefox-extension.test.js`, `tests/safari-extension.test.js`, `tests/pwa-package.test.js`); and sync `README.md`, `INSTALL.md`, `PRODUCT_VISION.md`, and `store/STORE_LISTING.md`.

### Out of Scope

- PWA-only lifecycle features (`Install App`, `Reload to update`, `Offline ready` badge, `manifest.webmanifest` edits beyond rebuild, and offline caching logic).
- Weakening extension privacy-safe defaults (`camera.enabled` stays `false`, `camera.blur` stays `true`, default `shader` stays `"voice"`).
- Injecting **Device / Tab** (`getDisplayMedia`) audio into outgoing WebRTC call microphones (strictly preview-only in the popup/standalone tab).
- External npm/bundler dependencies or Tier 3 OS virtual camera drivers (`CMIOExtension`).

---

## Requirements Traceability Matrix

| ID | Requirement / Risk | TDD Phase | Source File(s) | Target Test File(s) |
| --- | --- | --- | --- | --- |
| `EXT-1` | Single-source-of-truth `HORIZON_FRAGMENT_SHADER`, `DEFAULT_HORIZON_CAMERA`, `AVATAR_SHADER_IDS`, `AVATAR_SHADER_META.horizon`, and `index.html` deduplication | Phase 1 | `src/shaders/avatar-shaders.js`, `index.html` | `tests/shader-contract.test.js` |
| `EXT-2` | Backwards-compatible settings (`paused`, `shortcutsEnabled`, `horizon`, per-shader `audioReactive`/`cameraEnabled`), clamping, legacy JSON import, `storage.sync` size budget | Phase 2 | `src/avatar-settings.js` | `tests/avatar-settings.test.js` |
| `EXT-3` | `programs.horizon` + 12 `uHorizon` uniforms + `dispose()`, steer/spring-back/altitude/`resetCamera`/`setDragging`, `paused` freezing `simTime` while passing `rawDt` to `analyzer.update`, per-shader audio/camera gating + `clearCameraTexture`, `getStats().beatPulse` | Phase 3 | `src/avatar-engine.js` | `tests/avatar-engine.test.js` |
| `EXT-4` | `VIRTUAL_CAMERA_LABEL = "Shader Avatar Camera"`, `needsPhysicalCamera()` stability under per-shader `cameraEnabled: false`, accurate `audioReactiveRunning` under per-shader `audioReactive: false` | Phase 3 | `src/avatar-media-bridge.js` | `tests/avatar-media-bridge.test.js` |
| `EXT-5` | 2×2 4-tab layout & roving keyboard nav, `#panel-horizon`, per-shader Sound/Camera toggles, `#pause-btn` vs `#enabled-btn` (`#preview-paused-badge` preserved), `#beat-dot`, 24-bar `<canvas id="audio-meter">`, `#audio-gain` `step="0.05"`, `dblclick` reset, `#shortcuts-toggle` & `1`–`4`/`P`/`F` shortcuts | Phase 4 | `extension/popup.html`, `extension/popup.css`, `src/extension/popup-controller.js` | `tests/popup-controller.test.js`, `tests/extension-package.test.js` |
| `EXT-6` | Fullscreen (`#fullscreen-btn`, `#fs-exit-btn`) & Device / Tab audio (`#test-tab-audio-btn`) supporting standalone Fullscreen/`startTab()` and action-popup routing to `popup.html?standalone=1` / `popup.html?standalone=1#tab-audio`, plus `options.html`/`options.js` Horizon, `#options-paused`, and Full-Tab Preview button | Phase 4 | `extension/popup.html`, `extension/popup.css`, `src/extension/popup-controller.js`, `extension/options.html`, `extension/options.js` | `tests/popup-controller.test.js`, `tests/extension-package.test.js`, `tests/firefox-extension.test.js` |
| `EXT-7` | `extension/manifest.json` updated within CWS/AMO char limits (`name` ≤ 75, `description` ≤ 132), `extension/page-bridge.js` bundle hygiene (no `createAudioCaptureController` / `src/llm/*`), zero Firefox AMO forbidden patterns, fresh `./build-extension.sh` & `./build-pwa.sh` outputs | Phase 5 | `extension/manifest.json`, `extension/*`, `dist/*`, `safari/*`, `sw.js` | `tests/extension-package.test.js`, `tests/cws-package.test.js`, `tests/firefox-extension.test.js`, `tests/safari-extension.test.js`, `tests/pwa-package.test.js` |
| `EXT-8` | Documentation & CWS Store Listing sync | Phase 6 | `README.md`, `INSTALL.md`, `PRODUCT_VISION.md`, `store/STORE_LISTING.md` | `tests/cws-package.test.js` |

---

## TDD Workflow & Harness Rules

1. **Red**: Write or update failing deterministic `Deno.test` cases (covering both happy paths and realistic sad/edge paths) in each phase's target test file(s) before touching production code.
2. **Green**: Implement the smallest production change needed to satisfy the tested behavior without refactoring unrelated code.
3. **Refactor**: Keep comments minimal and intent-focused; never add file header comments to new files, and remove any existing top-of-file header comment if a modified file has one.
4. **Manual Verification Gate**: Per Luke's Coding Harness, the assistant writes/updates test files and production code without running `deno test` directly; Luke runs the listed `deno test --allow-read` and `deno check` commands manually.

---

## Ordered Phased TDD Implementation Steps

### Phase 1: Single-Source-of-Truth Sonic Horizon Shader Extraction
**Target Source**: `src/shaders/avatar-shaders.js`, `index.html`
**Target Tests**: `tests/shader-contract.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Import `HORIZON_FRAGMENT_SHADER`, `DEFAULT_HORIZON_CAMERA`, `AVATAR_SHADER_IDS`, and `AVATAR_SHADER_META` from `../src/shaders/avatar-shaders.js`.
  - Register `"fs-horizon": HORIZON_FRAGMENT_SHADER` in `EXTRACTED_SHADERS`.
  - Assert `AVATAR_SHADER_IDS` deeply equals `["voice", "singularity", "horizon", "custom"]`.
  - Assert `DEFAULT_HORIZON_CAMERA` deeply equals `{ x: 0, y: 0, altitude: 1.55 }` and is frozen.
  - Assert `AVATAR_SHADER_META.horizon` exposes 5 palettes including `"Midnight Moon (Night)"` at index `4` and bounds `speed: { min: 0.2, max: 2.5, step: 0.05, default: 1.0 }`, `peaks: { min: 0.4, max: 2.2, step: 0.05, default: 1.0 }`, `palette: { min: 0, max: 4, default: 0 }`.
  - Verify `HORIZON_FRAGMENT_SHADER` starts with `#version 300 es`, has balanced delimiters, declares unified audio uniforms (`u_audio`, `u_beatPulse`, `u_audioActive`, `u_audioReact`, `u_audioTex`), samples both FFT (`0.25`) and waveform (`0.75`) rows, branches on `u_palette == 4`, and every declared uniform is bound on `programs.horizon` in `index.html`.
- **Sad / edge paths**:
  - Assert `index.html` no longer contains an inline `<script id="fs-horizon">` tag (preventing duplicate GLSL drift).
  - Assert `index.html`'s single `<script type="module">` imports `HORIZON_FRAGMENT_SHADER` from `./src/shaders/avatar-shaders.js`.

#### Green — Implementation Changes
- Move the GLSL ES 3.00 source of `<script id="fs-horizon">` from `index.html` into `src/shaders/avatar-shaders.js` as exported `HORIZON_FRAGMENT_SHADER`.
- Export `DEFAULT_HORIZON_CAMERA = Object.freeze({ x: 0, y: 0, altitude: 1.55 })`.
- Update `AVATAR_SHADER_IDS` to `Object.freeze(["voice", "singularity", "horizon", "custom"])`.
- Add `AVATAR_SHADER_META.horizon` with palettes `["Synthwave Sunset", "Cyber Teal", "Solar Flare", "Aurora Borealis", "Midnight Moon (Night)"]` and parameter bounds for `speed`, `peaks`, and `palette`.
- Update `index.html` to remove `<script id="fs-horizon">`, import `HORIZON_FRAGMENT_SHADER` from `./src/shaders/avatar-shaders.js`, and compile `programs.horizon` with `HORIZON_FRAGMENT_SHADER`.

---

### Phase 2: Backwards-Compatible Settings Schema Extensions
**Target Source**: `src/avatar-settings.js`
**Target Tests**: `tests/avatar-settings.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - `DEFAULT_AVATAR_SETTINGS` preserves privacy-safe defaults (`shader: "voice"`, `camera.enabled: false`, `camera.blur: true`, `audio.mode: "passthrough"`) and adds `paused: false`, `shortcutsEnabled: true`, `horizon: { speed: 1.0, peaks: 1.0, palette: 0, audioReactive: true, cameraEnabled: true }`, and per-shader `audioReactive: true` and `cameraEnabled: true` on `voice`, `singularity`, `horizon`, and `custom`.
  - `sanitizeAvatarSettings()` accepts `"horizon"` as a valid `shader` and preserves valid `paused`, `shortcutsEnabled`, `horizon`, and per-shader boolean flags.
  - `mergeAvatarSettings()` updates nested `horizon` fields and per-shader `audioReactive`/`cameraEnabled` flags without clobbering sibling properties.
  - `parseAvatarSettings()` cleanly backfills defaults when importing legacy JSON profiles missing `horizon`, `paused`, `shortcutsEnabled`, and per-shader `audioReactive`/`cameraEnabled`.
  - `serializeAvatarSettings()` round-trips cleanly and stays well under the 8,192-byte `storage.sync` per-item quota.
- **Sad / edge paths**:
  - Out-of-range numeric values clamp to bounds (`horizon.speed` → `[0.2, 2.5]`, `horizon.peaks` → `[0.4, 2.2]`, `horizon.palette` → integer `[0, 4]`).
  - `NaN`, `Infinity`, `-Infinity`, and negative palette indices fall back or clamp cleanly without leaking non-finite values.
  - Invalid non-boolean values (e.g., `"yes"`, `1`, `null`) for `paused`, `shortcutsEnabled`, and per-shader `audioReactive`/`cameraEnabled` fall back safely to defaults.
  - Invalid shader enum (e.g., `"mandelbulb"`) falls back to `"voice"`.
  - Malformed JSON or non-object JSON passed to `parseAvatarSettings()` fails safely without throwing.

#### Green — Implementation Changes
- Update `AvatarShaderId` JSDoc typedef to `"voice" | "singularity" | "horizon" | "custom"` and add `HorizonSettings` plus `audioReactive`/`cameraEnabled` fields to `VoiceOrbSettings`, `SingularitySettings`, `HorizonSettings`, and `CustomAvatarSettings`.
- Add `paused: false`, `shortcutsEnabled: true`, `horizon`, and per-shader `audioReactive: true`/`cameraEnabled: true` defaults to `DEFAULT_AVATAR_SETTINGS`.
- Update `sanitizeAvatarSettings()` and `mergeAvatarSettings()` to clamp `horizon` parameters, coerce all new booleans safely, and preserve backwards compatibility with legacy stored/exported JSON.

---

### Phase 3: Sonic Horizon, Pause, Per-Shader Gating & Beat Stats in Engine and Media Bridge
**Target Source**: `src/avatar-engine.js`, `src/avatar-media-bridge.js`
**Target Tests**: `tests/avatar-engine.test.js`, `tests/avatar-media-bridge.test.js`

#### Red — Tests to Write First
- **`tests/avatar-engine.test.js` — Happy paths**:
  - Compiles `programs.horizon` alongside existing programs and looks up/binds all 12 `uHorizon` uniforms (`u_resolution`, `u_time`, `u_audio`, `u_beatPulse`, `u_audioActive`, `u_audioReact`, `u_audioTex`, `u_steer`, `u_speed`, `u_peaks`, `u_altitude`, `u_palette`).
  - `orbitBy(dx, dy)` updates `horizonTarget` clamped to `x ∈ [-1.0, 1.0]` (`+ dx * 0.005`) and `y ∈ [-0.55, 0.65]` (`- dy * 0.005`).
  - `zoomBy(factor)` adjusts `horizonTarget.altitude` clamped to `[0.75, 3.6]`.
  - Idle spring-back decays `horizonTarget.x`/`y` toward `0` using `1 - Math.exp(-1.8 * dt)` when not dragging; calling `setDragging(true)` suppresses spring-back until `setDragging(false)`.
  - `resetCamera()` resets `horizonTarget` back to `DEFAULT_HORIZON_CAMERA` (`{ x: 0, y: 0, altitude: 1.55 }`).
  - `settings.paused: true` freezes `u_time` (`motionScale = 0`) while continuing to pass `rawDt` (not scaled `dt`) to `analyzer.update(...)`.
  - Per-shader `audioReactive: false` forces `u_audioActive = 0` even when global `settings.audio.reactive` is `true`.
  - Per-shader `cameraEnabled: false` skips camera compositing and calls `clearCameraTexture(gl, cameraTex)` even when global `settings.camera.enabled` is `true` and a `cameraVideo` is attached.
  - `getStats().beatPulse` reports the latest frame's beat pulse value.
  - `dispose()` deletes `programs.horizon`.
- **`tests/avatar-engine.test.js` — Sad / edge paths**:
  - Rendering Horizon with `null` or missing `cameraVideo` clears the camera texture cleanly without throwing.
  - Transient GPU video/audio upload errors do not crash the render loop.
  - Extreme/non-finite deltas passed to `orbitBy`, `zoomBy`, or `renderFrame` do not corrupt `horizonCam` or `horizonTarget`.
  - Switching from a shader with `cameraEnabled: false` back to one with `cameraEnabled: true` resumes compositing cleanly.
- **`tests/avatar-media-bridge.test.js` — Happy & sad paths**:
  - `VIRTUAL_CAMERA_LABEL` equals `"Shader Avatar Camera"`.
  - `needsPhysicalCamera()` stays `true` without tearing down or re-prompting the physical webcam stream when global `settings.camera.enabled` is `true` and the user switches to a shader with `cameraEnabled: false`.
  - `getStatus().audioReactiveRunning` returns `false` when the active shader sets `audioReactive: false` even if global `settings.audio.reactive` is `true`, `mode` is `"passthrough"`, and the `AudioContext` is `"running"`.
  - Switching back to a shader with `audioReactive: true` restores `audioReactiveRunning: true`.

#### Green — Implementation Changes
- **`src/avatar-engine.js`**:
  - Import `HORIZON_FRAGMENT_SHADER` and `DEFAULT_HORIZON_CAMERA` from `./shaders/avatar-shaders.js`.
  - Compile `programs.horizon`, register all 12 `uHorizon` uniform locations, and delete `programs.horizon` in `dispose()`.
  - Add `horizonCam`/`horizonTarget` state and `setDragging(active)` API; extend `orbitBy`, `zoomBy`, `resetCamera`, and `renderFrame` to handle `settings.shader === "horizon"`.
  - Compute `motionScale = settings.paused ? 0 : settings.reducedMotion ? 0.22 : 1.0` while still passing `rawDt` to `analyzer.update(...)`.
  - Gate live audio reactivity on `settings.audio.reactive && (settings[settings.shader]?.audioReactive ?? true)`.
  - Gate camera compositing on `settings.camera.enabled && (settings[settings.shader]?.cameraEnabled ?? true) && Boolean(cameraVideo)`, calling `clearCameraTexture(gl, cameraTex)` whenever camera pixels are inactive or opted out.
  - Track latest frame `beatPulse` and expose `beatPulse` on `getStats()`.
- **`src/avatar-media-bridge.js`**:
  - Update `VIRTUAL_CAMERA_LABEL` to `"Shader Avatar Camera"`.
  - Keep `needsPhysicalCamera()` tied to `Boolean(videoSessions.size > 0 && (!settings.enabled || settings.camera.enabled))`.
  - Factor `settings[settings.shader]?.audioReactive !== false` into `audioReactiveRunning` inside `getStatus()`.

---

### Phase 4: Popup & Options UI and Controller Parity
**Target Source**: `extension/popup.html`, `extension/popup.css`, `src/extension/popup-controller.js`, `extension/options.html`, `extension/options.js`
**Target Tests**: `tests/popup-controller.test.js`, `tests/extension-package.test.js`, `tests/firefox-extension.test.js`

#### Red — Tests to Write First
- **`tests/popup-controller.test.js`**:
  - Update `createPopupEnv()` mock DOM IDs to include: `beat-dot`, `pause-btn`, `fullscreen-btn`, `fs-exit-btn`, `tab-horizon`, `panel-horizon`, `horizon-palette`, `horizon-speed`, `horizon-speed-val`, `horizon-peaks`, `horizon-peaks-val`, `voice-audio-toggle`, `voice-camera-toggle`, `singularity-audio-toggle`, `singularity-camera-toggle`, `horizon-audio-toggle`, `horizon-camera-toggle`, `custom-audio-toggle`, `custom-camera-toggle`, `test-tab-audio-btn`, `audio-meter`, `shortcuts-toggle`.
  - Add mocks for `audioCaptureFactory` (`startTab`, `stop`, `readSamples`, `destroy`), 2D canvas context (`clearRect`, `fillRect`) on `#audio-meter`, and `requestFullscreen`/`exitFullscreen` on `#preview-frame` / `doc`.
  - **Happy paths**:
    - 4-tab selection (`voice`, `singularity`, `horizon`, `custom`) and roving keyboard navigation (`ArrowLeft`, `ArrowRight`, `ArrowUp`, `ArrowDown`, `Home`, `End`) update `aria-selected`, `tabIndex`, and panel visibility.
    - `#horizon-palette` saves immediately; `#horizon-speed` and `#horizon-peaks` debounce saves by 250ms on `input` and flush immediately on `change`, updating value readouts.
    - Per-shader **Sound** (`#<shader>-audio-toggle`) and **Camera** (`#<shader>-camera-toggle`) checkboxes persist independently for all 4 shaders without mutating global flags.
    - `#pause-btn` toggles `settings.paused` and `aria-pressed` independently from `#enabled-btn` (preserving existing `.is-paused` and `#preview-paused-badge` behavior when `#enabled-btn` is toggled off).
    - `#beat-dot` reflects `engine.getStats().beatPulse` when audio is active and `reducedMotion` is `false`.
    - 24-bar `<canvas id="audio-meter">` draws FFT spectrum bars via `clearRect`/`fillRect` while live mic or tab audio is active.
    - `#test-tab-audio-btn` in standalone mode (`isActionPopup: false`) stops any active mic test pipeline, calls `audioCapture.startTab()`, binds `audioCapture.readSamples` to `engine.setAudioReader(...)`, and updates `aria-pressed`.
    - `#test-tab-audio-btn` in action popup mode (`isActionPopup: true`) routes to `popup.html?standalone=1#tab-audio` via `openExtensionOptions` instead of triggering `getDisplayMedia()` inside the transient popup.
    - `#fullscreen-btn` and `#fs-exit-btn` toggle Fullscreen API on `#preview-frame` (syncing `aria-pressed` on `fullscreenchange`) in standalone mode (`isActionPopup: false`), and open `popup.html?standalone=1` when `isActionPopup: true`.
    - `dblclick` on `#preview-canvas` calls `engine.resetCamera()`.
    - Pointer drag calls `engine.setDragging(true)` on `pointerdown` and `engine.setDragging(false)` on `pointerup`/`pointercancel`.
    - `#shortcuts-toggle` persists `settings.shortcutsEnabled`; single-key shortcuts `1`–`4` select shaders, `P`/`p` toggles pause, and `F`/`f` toggles fullscreen / standalone tab.
    - `formatShaderLabel("horizon")` displays `"Sonic Horizon"` in call status text.
    - `cleanup()` calls `audioCapture.destroy()` and removes `fullscreenchange` and `keydown` listeners.
  - **Sad / edge paths**:
    - Single-key shortcuts are ignored when `settings.shortcutsEnabled` is `false`, when `metaKey`/`ctrlKey`/`altKey` is held, or when `e.target.tagName` is `INPUT`, `SELECT`, or `TEXTAREA`.
    - `#beat-dot` stays hidden when `reducedMotion` is `true`, when global `audio.reactive` is `false`, or when the active shader sets `audioReactive: false`.
    - Failed or cancelled `audioCapture.startTab()` resets `#test-tab-audio-btn` `aria-pressed="false"` and surfaces an error cleanly.
    - Missing Fullscreen API or rejected `requestFullscreen()` does not throw or leave `aria-pressed` stuck.
- **`tests/extension-package.test.js`**:
  - Assert 4-tab ARIA structure including `#tab-horizon` and `#panel-horizon` with `aria-controls` / `aria-labelledby`.
  - Assert presence and labeling of `#pause-btn`, `#fullscreen-btn`, `#fs-exit-btn`, `#test-tab-audio-btn`, `#beat-dot` (`aria-hidden="true"`), `<canvas id="audio-meter">`, `#audio-level-meter` (`role="progressbar"`), `#shortcuts-toggle`, per-shader `data-audio-toggle` / `data-camera-toggle` checkboxes in all 4 panels, and `#audio-gain` `step="0.05"`.
  - Assert `.tablist` uses `grid-template-columns: repeat(2, 1fr)` and `popup.css` defines `.preview-frame:fullscreen`.
  - Assert `options.html` includes `<option value="horizon">Sonic Horizon</option>` in `#options-shader`, `#options-paused`, and an **Open Full-Tab Preview** button.
  - Assert zero `.innerHTML =` or inline `<script>` additions in extension UI files.
  - Keep verifying `extension/page-bridge.js` does NOT bundle `createAudioCaptureController` or `src/llm/*`.
- **`tests/firefox-extension.test.js`**:
  - Update `loadOptionsHarness()` mock DOM IDs to include `#options-paused` and the Full-Tab Preview button.
  - Add tests verifying `#options-paused` persists `paused`, `#options-shader` accepts `"horizon"`, and clicking the Full-Tab Preview button opens `popup.html?standalone=1`.
  - Keep AMO static audit passing (no `.innerHTML =`, `eval()`, `new Function()`, `document.write()`, inline `<script>`, or remote URLs).

#### Green — Implementation Changes
- **`extension/popup.html` & `extension/popup.css`**:
  - Add `#beat-dot`, `#pause-btn`, `#fullscreen-btn`, `#fs-exit-btn`, `#tab-horizon`, `#panel-horizon` (`#horizon-palette` with 5 options including `Midnight Moon (Night)`, `#horizon-speed`, `#horizon-peaks`), per-shader Sound/Camera checkboxes in all 4 panels, `#test-tab-audio-btn`, `<canvas id="audio-meter" width="140" height="24" aria-hidden="true">`, and `#shortcuts-toggle`.
  - Update `#audio-gain` to `step="0.05"`.
  - Update `.tablist` to a 2×2 grid (`grid-template-columns: repeat(2, 1fr);`) and add `.preview-frame:fullscreen`, `:focus-visible`, `@media (forced-colors: active)`, and `@media (prefers-reduced-motion: reduce)` styles for all new elements.
- **`src/extension/popup-controller.js`**:
  - Import `createAudioCaptureController` from `../audio-capture.js` and `AUDIO_TEX_WIDTH` / `packAudioTextureData` from `../audio-analysis.js`.
  - Accept optional `audioCaptureFactory` in `deps`.
  - Wire 4-tab selection & roving keyboard navigation, Horizon controls (immediate palette, 250ms debounced sliders), per-shader Sound/Camera toggles, `#pause-btn` (keeping `#enabled-btn` / `#preview-paused-badge` behavior intact), `#beat-dot` pulse, 24-bar `#audio-meter` canvas drawing (`clearRect`/`fillRect`), `#test-tab-audio-btn` (standalone `startTab()` vs action-popup `popup.html?standalone=1#tab-audio`), `#fullscreen-btn` & `#fs-exit-btn` (standalone Fullscreen API vs action-popup `popup.html?standalone=1`), canvas `dblclick` reset, `engine.setDragging?.(true/false)`, `#shortcuts-toggle` + `1`–`4`/`P`/`F` shortcuts, `formatShaderLabel("horizon")`, and full cleanup in `cleanup()`.
- **`extension/options.html` & `extension/options.js`**:
  - Add `<option value="horizon">Sonic Horizon</option>` to `#options-shader`, `#options-paused` checkbox wired to `settings.paused`, and an **Open Full-Tab Preview** button opening `popup.html?standalone=1`.
  - Update Quick Start copy and shader label formatting for **Sonic Horizon**.

---

### Phase 5: Manifest Update & Multi-Target Rebuilds
**Target Source**: `extension/manifest.json`, rebuilt outputs under `extension/`, `dist/cws/`, `dist/firefox/`, `dist/safari/`, `safari/`, `sw.js`, `dist/pwa/`
**Target Tests**: `tests/extension-package.test.js`, `tests/cws-package.test.js`, `tests/firefox-extension.test.js`, `tests/safari-extension.test.js`, `tests/pwa-package.test.js`

#### Red — Tests to Write First
- Verify in `tests/extension-package.test.js` that `extension/manifest.json` satisfies `manifest.name.length <= 75` and `manifest.description.length <= 132` and mentions Sonic Horizon.
- Confirm `extension/lib/*` sync, `extension/page-bridge.js` bundle hygiene (`createAudioCaptureController` and `src/llm/*` absent), and SHA-256 release manifests stay asserted across CWS, Firefox, Safari, and PWA package tests.

#### Green — Implementation Changes
- Update `extension/manifest.json`:
  - `name`: `"Shader Avatar — Voice Orb, Singularity, Horizon & Custom"` (56 / 75 chars)
  - `description`: `"Apply live audio-reactive Voice Orb, Singularity, Sonic Horizon, or custom AI GLSL shaders to browser video and audio calls."` (124 / 132 chars)
- Run `./build-extension.sh` to regenerate `extension/page-bridge.js`, sync `extension/lib/`, audit and package `dist/cws/`, `dist/firefox/`, `dist/safari/`, and regenerate `safari/`.
- Run `./build-pwa.sh` to re-stamp `sw.js` `CACHE_VERSION` and restage `dist/pwa/` after extracting `HORIZON_FRAGMENT_SHADER` from `index.html`.

---

### Phase 6: Documentation & Store Listing Sync
**Target Source**: `README.md`, `INSTALL.md`, `PRODUCT_VISION.md`, `store/STORE_LISTING.md`
**Target Tests**: `tests/cws-package.test.js`

- Document **Sonic Horizon** (including Midnight Moon), per-shader **Sound**/**Camera** toggles, **Pause / Resume**, standalone full-tab preview (`popup.html?standalone=1` for Fullscreen & Device/Tab audio), 24-bar FFT spectrum meter, beat pulse dot, and single-key shortcuts (`1`–`4`, `P`, `F`) across `README.md`, `INSTALL.md`, and `PRODUCT_VISION.md`.
- Update CWS listing name, summary, description, and reviewer instructions in `store/STORE_LISTING.md` to match `extension/manifest.json`, keeping `tests/cws-package.test.js` assertions (`Single Purpose Statement`, `Reviewer Verification Instructions`, `dist/cws/shader-avatar-cws-v1.0.0.zip`) intact.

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
9. **Deterministic unit tests**: Mock timers, `localStorage`/`storage`, `audioCaptureFactory`, 2D canvas context, Fullscreen API, and `window`/`navigator` in tests; never rely on real wall-clock waits or live hardware/network, and restore globals in `try/finally`.

---

- **Deviation noted during implementation**: `openExtensionOptions()` in `src/extension/webext-api.js` was updated so non-default targets with query strings (such as `popup.html?standalone=1` and `popup.html?standalone=1#tab-audio`) open directly via `tabs.create()` / `window.open()` instead of calling `runtime.openOptionsPage()`, with corresponding coverage added in `tests/webext-api.test.js`.

## Verification

### Automated Unit Tests & Type Check (for Luke to run manually)

- Per-phase focused runs:
  - `deno test --allow-read tests/shader-contract.test.js`
  - `deno test --allow-read tests/avatar-settings.test.js`
  - `deno test --allow-read tests/avatar-engine.test.js tests/avatar-media-bridge.test.js`
  - `deno test --allow-read tests/popup-controller.test.js tests/extension-package.test.js tests/firefox-extension.test.js`
  - `deno test --allow-read tests/cws-package.test.js tests/safari-extension.test.js tests/pwa-package.test.js`
- Full test suite & type check:
  - `deno test --allow-read`
  - `deno check src/*.js src/shaders/*.js src/llm/*.js src/extension/*.js scripts/*.js`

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
