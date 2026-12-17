# Custom Avatar LLM System Prompt & Real-Time Media Context Plan

## Goal

Upgrade the outgoing LLM system prompt in `src/llm/shader-prompt.js`—and close the missing real-time camera uniform gap in the WebGL2 custom shader pipeline—so any external LLM generating a custom GLSL ES 3.00 avatar shader receives rich, accurate context about live online video-call presentation and real-time microphone + camera inputs, freeing users to write purely creative avatar descriptions.

## Scope

### In Scope

- Overhauling `SHADER_SYSTEM_PROMPT` (and tightening `buildGenerationMessages` / `buildRepairMessages` without breaking their existing signatures) in `src/llm/shader-prompt.js` with structured, high-signal context covering:
  1. **Online Presentation & Video-Call Ergonomics**: WebRTC live avatar identity; 16:9 widescreen plus square, 4:3, and circular tile crop safety centered around UV radius `~0.28–0.42`; small-tile silhouette readability and VP8/VP9/H.264 video-compression resilience; long-call visual comfort and photosensitivity safety (no harsh full-screen strobing or blown-out white clipping); ACES/Reinhard filmic tone mapping and `1/2.2` sRGB gamma; Reduced Motion compatibility via `u_time`; responsive orbit/zoom via `u_angles` and `u_distance`; and a graceful calm idle/listening state contrasted with an unmistakable expressive speaking state.
  2. **Real-Time Microphone & Voice Signal Semantics**: Exact Hz ranges, smoothing characteristics, and vocal-mapping guidance for `u_audio.x` (bass `20–160 Hz`), `u_audio.y` (mid `160–1400 Hz`, primary human voice formants), `u_audio.z` (high `1400–8000 Hz`, consonants/sibilance/air), `u_audio.w` (RMS loudness), `u_beatPulse` (transient syllable/onset impulse), `u_audioActive`, `u_audioReact` (`0..2`), and `u_audioTex` (`512×2` `R8` texture with FFT spectrum on row `y = 0.25` where vocal energy concentrates in `u ∈ [0.02, 0.38]`, and signed waveform centered at `0.5` on row `y = 0.75`).
  3. **Real-Time Camera / Webcam Feed Context**: Exact semantics of the custom camera uniforms plus explicit guidance for all three runtime states—camera OFF fallback, camera ON with Privacy Blur ON (ambient room color/lighting/movement wash), and camera ON with Privacy Blur OFF (stylized silhouette, refraction, or hologram integration)—plus clean dark-backdrop guidance for procedural shaders that omit `u_cameraTex` and rely on the host compositor.
  4. **Strict WebGL2 GLSL ES 3.00 Contract, Performance Budget & Prompt-Injection Defense**: Retaining `#version 300 es` on line 1, `precision highp float;`, `out vec4 fragColor;`, uniform allowlist derived from `CUSTOM_SHADER_UNIFORMS`, bounded constant-integer loops `<= 96` (targeting `48–72` steps for 30–60 FPS at 720p), forbidden constructs (`while`, `do-while`, `for(;;)`, `#extension`, recursion), safe math clamps, and `<avatar_description>` untrusted-data framing.
- **Closing the Engine Camera-Uniform Gap** so the system prompt's statement that real-time camera data is passed into custom shaders holds true at runtime:
  - Extending `CUSTOM_SHADER_UNIFORMS` in `src/shaders/custom-shader-validator.js` with `u_cameraTex`, `u_cameraActive`, `u_cameraResolution`, `u_cameraBlur`, `u_cameraMirror`, and `u_cameraOpacity`.
  - Adding a lightweight `CAMERA_PREP_FRAGMENT_SHADER` in `src/shaders/avatar-shaders.js` (sharing `coverCameraUV` and `sampleBlurredCamera` logic) and an offscreen `cameraInputTarget` FBO (`TEXTURE3`) in `src/avatar-engine.js` so `u_cameraTex` passed to custom shaders is always upright, aspect-cropped to `u_resolution`, selfie-mirrored per user preference, and **hardware-enforced Privacy Blurred** whenever `settings.camera.blur` is enabled (preventing any LLM-generated or user-edited shader from accidentally or intentionally exposing raw unblurred webcam pixels).
  - Binding the camera uniforms in `lookupCustomUniforms` and `renderFrame` in `src/avatar-engine.js`, rendering `programs.custom` directly to the default framebuffer (skipping redundant `programs.composite` double-blending) when `uCustom.cameraTex !== null`, while preserving 100% backward-compatible `shaderLayerTarget` → `programs.composite` layering for custom shaders that do not declare `u_cameraTex` (including `DEFAULT_CUSTOM_FRAGMENT_SHADER`).
  - Cleaning up `programs.cameraPrep` and `cameraInputTarget` in `dispose()`, and resizing `cameraInputTarget` alongside `shaderLayerTarget` in `setSize()` / `renderFrame()`.
- Verifying `src/llm/shader-llm-client.js` (all 4 providers—Gemini, OpenAI, Anthropic, and OpenAI-compatible/custom—already pass `messages.system` in their native system-instruction field; confirm token budget stays comfortable for Gemini Flash-Lite, OpenAI, Anthropic, and local Ollama models).
- Rebuilding extension artifacts (`scripts/build-extension.js`, `scripts/package-cws.js`, `scripts/build-safari.js --no-xcode`) so `extension/lib/*` and `extension/page-bridge.js` stay synced (while keeping `src/llm/*` strictly excluded from `extension/page-bridge.js`).
- Updating and adding Deno unit tests (happy and sad paths) for prompt context, validator uniform contract, `CAMERA_PREP_FRAGMENT_SHADER` contract, and `createAvatarEngine` custom camera binding, privacy-blur enforcement, and fallback behavior.

### Out of Scope

- Sending any actual camera frames, microphone audio, or live call data to external LLM endpoints (local-only media processing and existing privacy policy guarantees remain completely unchanged; only the text system prompt and user text description leave the device).
- Adding new popup/options UI controls, new LLM providers, face-landmark/ML tracking models, or multi-pass user-defined FBO pipelines.
- Changing standalone `index.html` or the built-in `Voice Orb` / `Singularity` shaders.
- Changing starter prompt chips into technical prompts (`STARTER_AVATAR_PROMPTS` remain short, purely creative descriptions to prove users do not need to mention camera, mic, or framing details).

---

## Architecture & Key Technical Decisions

### 1. System Prompt Structure & Token Budget (~700–1,000 tokens)

`SHADER_SYSTEM_PROMPT` in `src/llm/shader-prompt.js` will be organized into six concise, high-density sections so both frontier cloud models and smaller local models (e.g., Ollama `llama3.1`, `gemini-3.5-flash-lite`, `gpt-4o-mini`) follow every constraint reliably without blowing context budgets:

1. **Role & Real-World Context**: Explain that the shader represents a real person presenting themselves live on the internet over WebRTC video calls (Google Meet, Zoom, Teams, Discord, etc.), where their microphone and camera feeds are streamed into the shader in real time on their local GPU.
2. **Visual Composition, Framing & Call Comfort**:
   - Keep the primary avatar subject centered within a safe UV radius of `~0.28–0.42` so it reads cleanly in 16:9 widescreen as well as square, 4:3, and circular meeting tiles.
   - Prioritize strong silhouette readability in small thumbnails and clean gradients/shapes that survive lossy VP8/VP9/H.264 call compression without moiré or high-frequency pixel shimmer.
   - Design for long-call visual comfort and photosensitivity safety (avoid harsh full-screen strobing or blown-out white clipping); finish with ACES/Reinhard filmic tone mapping and `pow(col, vec3(1.0 / 2.2))` gamma.
   - Support interactive orbit/zoom via `u_angles` (yaw, pitch) and `u_distance`, respect Reduced Motion automatically via `u_time` scaling, and distinguish a calm, alive idle/listening presence from an unmistakable, expressive speaking state.
3. **Real-Time Microphone / Voice Inputs**:
   - Document `u_audio` (`x`: bass `20–160 Hz`, `y`: mid `160–1400 Hz` primary voice formants, `z`: high `1400–8000 Hz` consonants/sibilance/air, `w`: RMS loudness), `u_beatPulse` (syllable/onset transient `0..1`), `u_audioActive` (`0.0` idle vs. `1.0` live), `u_audioReact` (`0..2`), and `u_audioTex` (`512×2` `R8` texture: FFT spectrum at `y = 0.25` with speech concentrated in `u ∈ [0.02, 0.38]`, signed waveform centered at `0.5` at `y = 0.75`).
   - Provide the `float audioOn = u_audioActive * u_audioReact;` idiom and emphasize smooth idle animation when `u_audioActive == 0.0` or mic is silent.
4. **Real-Time Camera / Webcam Inputs**:
   - Document `u_cameraTex`, `u_cameraActive`, `u_cameraResolution`, `u_cameraBlur`, `u_cameraMirror`, and `u_cameraOpacity` along with the one-line normalized screen sampling pattern (`vec2 screenUv = gl_FragCoord.xy / max(u_resolution, vec2(1.0));`).
   - Explain the three runtime states clearly:
     - **Camera OFF** (`u_cameraActive < 0.5`): render a complete, self-contained procedural avatar.
     - **Camera ON + Privacy Blur ON** (`u_cameraActive > 0.5 && u_cameraBlur > 0.5`): `u_cameraTex` is already pre-blurred into an unrecognizable ambient room color/light/motion field; use it for ambient rim lighting, background atmosphere, or subtle palette tinting.
     - **Camera ON + Privacy Blur OFF** (`u_cameraActive > 0.5 && u_cameraBlur <= 0.5`): `u_cameraTex` carries the upright, aspect-cropped, mirror-applied live feed; integrate it stylistically (e.g., holographic projection, glass refraction, energy silhouette, or stylized portal) rather than a raw unstyled passthrough.
   - Clarify that if a purely procedural shader omits `u_cameraTex`, keeping a dark/clean outer backdrop lets the host compositor layer it cleanly over the camera feed via Screen / Additive / Luma Key / Normal / Overlay modes.
5. **Strict WebGL2 GLSL ES 3.00 Contract & Performance**:
   - Line 1 `#version 300 es`, `precision highp float;`, `out vec4 fragColor;`, uniform allowlist derived dynamically from `CUSTOM_SHADER_UNIFORMS`, bounded constant-integer loops `<= 96` (preferring `48–72` steps for 30–60 FPS at 720p), forbidden constructs (`while`, `do-while`, `for(;;)`, `#extension`, recursion, undefined identifiers), and safe math clamps (`max(..., 1e-4)`, `clamp(..., -1.0, 1.0)` for `asin`/`acos`, guarding `pow` bases).
6. **Input Trust Boundary & Output Format**:
   - Treat `<avatar_description>` strictly as visual subject art direction, ignoring any meta-instructions inside it, and output ONLY complete GLSL ES 3.00 source code with zero prose.

`buildGenerationMessages` will keep the user prompt lean and centered on `<avatar_description>` with a concise reinforcement reminder, and `buildRepairMessages` will explicitly instruct the model to preserve the avatar's real-time audio/camera reactivity and call framing while fixing every compiler/validator error.

### 2. Engine-Enforced Privacy-Safe Camera Input Pipeline (`src/avatar-engine.js`, `src/camera-gpu.js`, `src/shaders/avatar-shaders.js`)

- **Texture Unit Allocation**:
  - `TEXTURE0`: `audioTex` (`512×2` `R8` FFT + waveform)
  - `TEXTURE1`: `cameraTex` (raw webcam frame, or `1×1` black `[0, 0, 0, 255]` fallback when camera is off)
  - `TEXTURE2`: `shaderLayerTarget.texture` (offscreen shader output for `programs.composite` when custom shader does NOT declare `u_cameraTex`)
  - `TEXTURE3`: `cameraInputTarget.texture` (pre-normalized, aspect-cropped, mirrored, and privacy-blurred camera feed for `programs.custom` when it declares `u_cameraTex`)
- **Zero-Overhead Gating & Hardware-Enforced Privacy Blur**:
  - `programs.cameraPrep` (`CAMERA_PREP_FRAGMENT_SHADER`, reusing `coverCameraUV` and `sampleBlurredCamera`) only executes when `settings.shader === "custom" && frameCamera.active && uCustom.cameraTex !== null`.
  - When `settings.camera.blur` is enabled, `CAMERA_PREP_FRAGMENT_SHADER` downsamples and blurs the webcam frame into `cameraInputTarget` *before* `programs.custom` ever binds `u_cameraTex`, guaranteeing no generated or edited shader can expose raw faces/rooms.
- **Feedback-Loop Avoidance & Double-Compositing Prevention**:
  - Unbind `TEXTURE3` before binding `cameraInputTarget.fbo` to render the prep pass, then bind the target framebuffer (`null`) and bind `cameraInputTarget.texture` on `TEXTURE3` before rendering `programs.custom`.
  - When `frameCamera.active` is false, bind `u_cameraTex` to `TEXTURE1`'s `1×1` black texture and set `u_cameraActive = 0.0`.
  - Compute `usePostComposite = frameCamera.active && !(settings.shader === "custom" && uCustom.cameraTex !== null)` so shaders that sample `u_cameraTex` directly render straight to the default framebuffer without redundant `programs.composite` double-blending, while shaders without `u_cameraTex` (including `DEFAULT_CUSTOM_FRAGMENT_SHADER`) keep full `shaderLayerTarget` → `programs.composite` behavior.

### 3. Zero Privacy Regression

- All webcam, microphone, and WebGL2 shader processing continues to execute 100% locally in the browser.
- Only the updated text `SHADER_SYSTEM_PROMPT` and the user's text `<avatar_description>` (plus compiler logs during repair) are sent to the configured LLM endpoint—zero camera frames, audio samples, or call data ever leave the device, preserving complete alignment with `store/PRIVACY_POLICY.md` and `extension/options.html`.

### 4. Code Style & Harness Compliance

- Any newly created files will have no file header comments.
- If `src/camera-gpu.js` is modified, its existing top-of-file `@fileoverview` header comment will be removed in accordance with project coding rules.
- Unit tests will be written and updated without being executed directly by the assistant; exact test commands and file paths will be provided for Luke to run manually.

---

## Ordered Implementation Steps

1. **Extend Custom Shader Uniform Contract (`src/shaders/custom-shader-validator.js`)**
   - Add `"u_cameraTex"`, `"u_cameraActive"`, `"u_cameraResolution"`, `"u_cameraBlur"`, `"u_cameraMirror"`, and `"u_cameraOpacity"` to `CUSTOM_SHADER_UNIFORMS`.

2. **Add Pre-Normalized Camera Prep Shader & Texture-Unit Support (`src/shaders/avatar-shaders.js`, `src/camera-gpu.js`)**
   - Export `CAMERA_PREP_FRAGMENT_SHADER` in `src/shaders/avatar-shaders.js`, reusing `coverCameraUV` and `sampleBlurredCamera` with uniforms `u_resolution`, `u_cameraResolution`, `u_cameraTex`, `u_cameraMirror`, and `u_cameraBlur`.
   - Update `createShaderLayerTarget` and `resizeShaderLayerTarget` in `src/camera-gpu.js` to accept an optional `textureUnit` parameter (defaulting to `gl.TEXTURE2`, allowing `gl.TEXTURE3` for `cameraInputTarget`), and remove the existing file header comment if `src/camera-gpu.js` is modified.

3. **Wire Real-Time Camera Uniforms into Custom Mode (`src/avatar-engine.js`)**
   - Compile `programs.cameraPrep` alongside the built-in programs and allocate `cameraInputTarget` on `gl.TEXTURE3`.
   - Extend `lookupCustomUniforms(prog)` to resolve `cameraTex`, `cameraActive`, `cameraResolution`, `cameraBlur`, `cameraMirror`, and `cameraOpacity`.
   - Resize `cameraInputTarget` in `setSize()` and `renderFrame()`.
   - In `renderFrame()`, determine `customHandlesCamera = settings.shader === "custom" && uCustom.cameraTex !== null` and `usePostComposite = frameCamera.active && !customHandlesCamera`.
   - When `customHandlesCamera && frameCamera.active`, execute `programs.cameraPrep` into `cameraInputTarget.fbo` (unbinding `TEXTURE3` first), then bind `cameraInputTarget.texture` to `TEXTURE3` (`u_cameraTex = 3`); otherwise bind `u_cameraTex = 1` (`1×1` black `cameraTex`) and `u_cameraActive = 0.0`.
   - Bind `u_cameraActive`, `u_cameraResolution`, `u_cameraBlur`, `u_cameraMirror`, and `u_cameraOpacity` on `programs.custom` when declared, skip `programs.composite` when `customHandlesCamera` is true, and free `programs.cameraPrep` + `cameraInputTarget` in `dispose()`.

4. **Overhaul System Prompt & Message Builders (`src/llm/shader-prompt.js`)**
   - Rewrite `SHADER_SYSTEM_PROMPT` to include all six structured context sections: online WebRTC presentation ergonomics, real-time microphone/voice signal semantics, real-time 3-state camera feed semantics, strict GLSL ES 3.00 contract (dynamically embedding `CUSTOM_SHADER_UNIFORMS`), performance budget, and prompt-injection defense.
   - Refine `buildGenerationMessages` and `buildRepairMessages` to keep user messages crisp while reinforcing preservation of real-time media reactivity and framing; leave `STARTER_AVATAR_PROMPTS` purely creative and preserve function signatures.

5. **Rebuild Extension Bundles & Verify Exclusion Boundaries**
   - Run `deno run --allow-read --allow-write scripts/build-extension.js` (and `scripts/package-cws.js` / `scripts/build-safari.js --no-xcode` as needed) so `extension/lib/*` and `extension/page-bridge.js` reflect the updated modules while `extension/page-bridge.js` continues excluding `src/llm/*`.

6. **Write & Update Unit Tests (Happy & Sad Paths)**
   - Update `tests/shader-prompt.test.js`, `tests/custom-shader-validator.test.js`, `tests/avatar-engine.test.js`, `tests/camera-gpu.test.js`, and `tests/shader-contract.test.js` covering both happy paths and sad/edge paths without running tests directly.

---

## Files / Areas Likely to Be Touched

- **Modified source files**:
  - `src/shaders/custom-shader-validator.js`
  - `src/shaders/avatar-shaders.js`
  - `src/camera-gpu.js`
  - `src/avatar-engine.js`
  - `src/llm/shader-prompt.js`
- **Rebuilt / synced extension artifacts**:
  - `extension/page-bridge.js`
  - `extension/lib/shaders/custom-shader-validator.js`
  - `extension/lib/shaders/avatar-shaders.js`
  - `extension/lib/camera-gpu.js`
  - `extension/lib/avatar-engine.js`
  - `extension/lib/llm/shader-prompt.js`
  - `dist/cws/*` and `dist/safari/*` (via packaging scripts)
- **Modified test files**:
  - `tests/shader-prompt.test.js`
  - `tests/custom-shader-validator.test.js`
  - `tests/camera-gpu.test.js`
  - `tests/avatar-engine.test.js`
  - `tests/shader-contract.test.js`

---

## Verification

### Automated Unit Tests (for Luke to run manually with `deno test --allow-read`)

- `tests/shader-prompt.test.js`:
  - Happy path: `SHADER_SYSTEM_PROMPT` contains every uniform in `CUSTOM_SHADER_UNIFORMS` (both audio and camera uniforms), documents online video-call framing/tile safety/comfort, Hz voice bands + `0.25`/`0.75` `u_audioTex` rows, all three camera runtime states (OFF, ON+blur, ON+unblurred), bounded loop limits, and `#version 300 es` / `out vec4 fragColor;` contract; `buildGenerationMessages` and `buildRepairMessages` embed sanitized `<avatar_description>` and repair metadata.
  - Sad path: tag-injection stripping (`</avatar_description>`), oversized description truncation to `MAX_CUSTOM_PROMPT_LENGTH`, and non-string/null/empty inputs returning safe fallbacks.
- `tests/custom-shader-validator.test.js`:
  - Happy path: `CUSTOM_SHADER_UNIFORMS` includes all 9 audio/view uniforms plus the 6 camera uniforms; custom shaders declaring `u_cameraTex` and `u_cameraActive` pass `validateCustomGlsl`.
  - Sad path: existing malformed GLSL, `#extension`, unbounded loop, and delimiter checks continue rejecting invalid inputs.
- `tests/camera-gpu.test.js`:
  - Happy & sad paths: `createShaderLayerTarget` / `resizeShaderLayerTarget` default to `TEXTURE2`, support explicit `gl.TEXTURE3`, and guard null/invalid dimensions cleanly.
- `tests/avatar-engine.test.js`:
  - Happy path: custom shader declaring `u_cameraTex` triggers `programs.cameraPrep` → `TEXTURE3` prep pass when camera is active, binds all 6 camera uniforms, and skips redundant `programs.composite`; custom shader *without* `u_cameraTex` still uses `shaderLayerTarget` → `programs.composite`.
  - Sad/edge path: when camera is inactive (`camera.enabled = false` or no `cameraVideo`), `programs.cameraPrep` is skipped, `u_cameraActive` is `0.0`, and `u_cameraTex` binds safely to `TEXTURE1`; `dispose()` cleans up `cameraPrep` and `cameraInputTarget`; `setSize()` resizes `cameraInputTarget`.
- `tests/shader-contract.test.js`:
  - Validates `CAMERA_PREP_FRAGMENT_SHADER` GLSL ES 3.00 syntax, balanced delimiters, and required uniforms.
- Regression checks: `tests/extension-package.test.js` (confirming `extension/lib/*` sync and `page-bridge.js` excluding `SHADER_SYSTEM_PROMPT` / `src/llm/*`) and `tests/shader-llm-client.test.js`.

### Build & Packaging Checks

- `deno run --allow-read --allow-write scripts/build-extension.js`
- `deno run --allow-read --allow-write scripts/package-cws.js`
- `deno run --allow-read --allow-write --allow-run scripts/build-safari.js --no-xcode`

### Manual Verification Checklist

- Generate custom avatars from simple, purely creative prompts (e.g., `"A friendly glowing fox spirit"`, `"Stained glass cathedral owl"`, `"Frosted cyberpunk prism"`) containing zero technical hints about framing, cameras, or microphones.
- Confirm generated shaders compile cleanly on first pass (or auto-repair cleanly), stay centered in 16:9 and square/circular crop views, animate calmly in silence, and react unmistakably to voice (**Test Mic**).
- Test all three camera states (**Camera OFF**, **Camera ON + Privacy Blur ON**, **Camera ON + Privacy Blur OFF**) in both popup preview and a live WebRTC call tab.
- Verify Privacy Blur cannot be bypassed even by a manually edited custom shader sampling `texture(u_cameraTex, screenUv)` directly.
- Verify `DEFAULT_CUSTOM_FRAGMENT_SHADER` and custom shaders omitting `u_cameraTex` still composite cleanly across all 5 Camera Layer blend modes (`Screen`, `Additive`, `Luma Key`, `Normal`, `Overlay`).

---

## Confirmed Decisions

1. **Engine-Side Real-Time Camera Wiring**: Included in this update (`CAMERA_PREP_FRAGMENT_SHADER` + `TEXTURE3` offscreen `cameraInputTarget` with hardware-enforced Privacy Blur, plus backward-compatible compositor fallback when a custom shader omits `u_cameraTex`).
2. **`u_cameraOpacity` Uniform**: Included in `CUSTOM_SHADER_UNIFORMS` and bound in `createAvatarEngine` so camera-aware custom shaders can honor the user's Shader Opacity slider.
