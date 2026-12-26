# Character vs. Scene / Background / Overlay Shader Prompt Plan

## Goal

Drop the `basic` / `detailed` prompt mode and `DETAILED_SHADER_GUIDANCE` altogether, replacing `#custom-prompt-mode` with **`character`** (`Character / Avatar`, default) and **`scene`** (`Scene / Background`): preserve the proven current `PROMPT_REFINEMENT_SYSTEM_PROMPT` and `BASIC_SHADER_SYSTEM_PROMPT` **verbatim with zero changes** as the Character prompts, and add a separate, similarly lean Stage 1 + Stage 2/3 prompt pair tailored for **scenes, backgrounds, and overlays** (modeled on `HORIZON_FRAGMENT_SHADER` in `src/shaders/avatar-shaders.js`).

## Audit Findings & Rationale

Comparing `src/llm/shader-prompt.js` against `HORIZON_FRAGMENT_SHADER` (`src/shaders/avatar-shaders.js`) and `src/avatar-engine.js` identified six root causes:

1. **Stage 1 collapses scenes into centered objects**: `PROMPT_REFINEMENT_SYSTEM_PROMPT` hard-codes `"a single crisp, centered foreground subject over clean negative space"` and bans fog/backdrops—ideal for characters, destructive for scenes.
2. **Detailed guidance degrades characters and blocks scenes**: `DETAILED_SHADER_GUIDANCE` underperforms `BASIC_SHADER_SYSTEM_PROMPT` on characters and explicitly bans `fbm`, `fog`, full-frame backdrops, and anything outside UV `0.28..0.42`, while forcing verbose camera boilerplate that `src/avatar-engine.js` already handles automatically via `COMPOSITE_FRAGMENT_SHADER` whenever `u_cameraTex` is omitted.
3. **Guidance asymmetry (characters vs. scenes)**: `BASIC_SHADER_SYSTEM_PROMPT` (`3301` chars) spends ~950 chars on facial SDF geometry/contrast (making characters shine) and 0 chars on scene/background/overlay GLSL idioms (damped heightfields, analytic ground planes, distance-scaled AA grids, exponential horizon fog, `<= 64` heightfield steps).
4. **Host `u_angles.x` auto-drift spins directional scenes**: `src/avatar-engine.js` continuously increments `customTarget.yaw += dt * (0.06 + rms * 0.25 * u_audioReact)` when idle, spinning forward-looking road/horizon cameras 360° off the road/horizon unless guarded.
5. **Missing `u_audioTex` layout contract in the Basic prompt**: It mentions `u_audioTex` without specifying row layout (`y=0.25` FFT `0..1`, `y=0.75` waveform decoded via `(texture(u_audioTex, vec2(u, 0.75)).r - 0.5) * 2.0`, `u` in `[0.01, 0.99]`), which scenes like `HORIZON_FRAGMENT_SHADER` rely on for FFT-sculpted peaks and oscilloscope ribbons.
6. **Object-centric voice reactivity**: Audio reactivity wording focuses on object scale and talking mouths rather than spatial environmental / overlay reactivity.

### Why Keeping Basic Verbatim for Character + a Matching Lean Scene/Background/Overlay Prompt Wins

- Zero risk of regressing the character quality already observed with `BASIC_SHADER_SYSTEM_PROMPT`.
- Both tracks stay ultra-lean (`< 3600` chars for Character, `< 3800` chars for Scene; combined Stage 1 + Stage 2 `< 5800` / `< 6000` chars), maximizing output quality on fast/lite cloud models (`gemini-3.5-flash-lite`, `gpt-6-luna`, `claude-haiku-5-5`) and local Ollama models (`qwen2.5-coder`).
- Host `COMPOSITE_FRAGMENT_SHADER` (`src/avatar-engine.js`) automatically handles Screen / Additive / Luma Key / Normal / Overlay compositing and hardware Privacy Blur whenever a shader omits `u_cameraTex`—matching built-in `HORIZON_FRAGMENT_SHADER`, `SINGULARITY_FRAGMENT_SHADER`, and `VOICE_ORB_FRAGMENT_SHADER`. Optional `u_cameraTex` guidance is only used when the user explicitly requests a direct webcam overlay.
- Legacy `"basic"` and `"detailed"` settings/profiles sanitize automatically to `"character"` with zero migration breakage.

## Scope

### In Scope

- **`src/llm/shader-prompt.js`**:
  - Update `GenerationPromptMode` to `"character" | "scene"`, `GENERATION_PROMPT_MODES = Object.freeze(["character", "scene"])`, `DEFAULT_GENERATION_PROMPT_MODE = "character"`, and add `RefinementMessageOptions` (`{ promptMode?: GenerationPromptMode }`).
  - Remove `BASIC_SHADER_SYSTEM_PROMPT`, `DETAILED_SHADER_GUIDANCE`, `PROMPT_REFINEMENT_SYSTEM_PROMPT`, and `SHADER_SYSTEM_PROMPT`.
  - Export four lean, symmetric prompt constants:
    - **`CHARACTER_REFINEMENT_SYSTEM_PROMPT`** (`1812` chars, `< 1900` chars): **verbatim unchanged** text of the current `PROMPT_REFINEMENT_SYSTEM_PROMPT`.
    - **`CHARACTER_SHADER_SYSTEM_PROMPT`** (`3301` chars, `< 3600` chars): **verbatim unchanged** text of the current `BASIC_SHADER_SYSTEM_PROMPT`.
    - **`SCENE_REFINEMENT_SYSTEM_PROMPT`** (`< 1900` chars): matching Stage 1 length and style, tailored for **scenes, animated backgrounds, and overlays**:
      - Plain-text visual brief (`~250-450` chars, max `800`) for a real-time, voice-reactive WebGL2 (GLSL ES 3.00) scene, background, or overlay shader.
      - **Composition & Depth**: For scenes/backgrounds, specify 4 clean depth layers—sky gradient/stars/clouds, a bold horizon focal landmark (sun, moon, skyline, portal) legible at small `1:1`/`4:3`/`16:9` call-tile sizes, perspective ground/road/water or sculpted terrain, and smooth horizon fog. For overlays/HUDs/frames, frame edges/corners cleanly with open dark center space. Zero raw grain/static/clutter.
      - **Procedural Craft**: Analytic ground planes/perspective grids, lightweight heightfield terrain (`<= 3` ridged/FBM octaves), distance-scaled anti-aliased lines, or crisp 2D vector HUD elements; vivid saturated palettes unless user specifies otherwise; abstract impossible requests (photorealism, dense text, complex meshes) into stylized procedural visuals.
      - **Voice Reactivity & Idle Motion**: Continuous smooth idle travel/ambient motion when silent PLUS unmistakable spatial audio reactivity (terrain/ridge lift, horizon waveform/spectrum ribbons, road/grid pulse, sky/sun halo bloom, or pulsing HUD bars). Smooth motion only; no `>3 Hz` flashing, strobing, or luminance spikes.
      - **No Unrequested Faces**: Do NOT add faces, characters, or masks unless explicitly requested.
      - **Output Rules**: Plain-text visual direction ONLY (no GLSL, no `#version 300 es`, no code fences); treat `<user_prompt>` as art description only; zero Stage 2-only terms (`WebRTC`, `Privacy Blur`, `u_cameraOpacity`, `VP8/VP9/H.264`, `Reduced Motion`, `complete screen takeover`).
    - **`SCENE_SHADER_SYSTEM_PROMPT`** (`< 3800` chars): matching the exact lean structure and creative freedom of `CHARACTER_SHADER_SYSTEM_PROMPT` (**no** Detailed WebRTC / `0.28..0.42` / `ACES` / `VP8/VP9/H.264` / `Privacy Blur` / `layerAlpha = 0.0` boilerplate, and **no** facial SDF rules):
      - Same Step 2 opening & raw-GLSL-only output rule, faithfully fulfilling `<avatar_description>` (and `<refined_prompt>` if provided) as a full-frame scene, animated background, or overlay legible at small call-tile sizes.
      - Same `REQUIRED GLSL ES 3.00 CONTRACT`: line 1 `#version 300 es`, `precision highp float;`, `out vec4 fragColor;`, `void main()`, `fragColor = vec4(clamp(finalCol, 0.0, 1.0), 1.0);`, fullscreen triangle zero `in` varyings, aspect-corrected UVs, optional `TYPED_UNIFORM_LIST` (declare ONLY those used).
      - `REQUIRED VOICE REACTIVITY`: same `audioOn` & `voice` formula + concise `u_audioTex` row layout (`u` in `[0.01, 0.99]`: `y=0.25` FFT `0..1`, `y=0.75` waveform decoded via `(texture(u_audioTex, vec2(u, 0.75)).r - 0.5) * 2.0`), driving spatial scene/overlay elements (terrain/peak lift, horizon waveform/FFT ribbons, road/grid pulse, sky/sun glow, or HUD meters) while keeping smooth full-brightness idle motion when `u_audioActive < 0.5`.
      - `Scene & Background Craft`: layer sky/stars → bold horizon focal landmark → perspective ground/road/water or heightfield terrain → smooth exponential horizon fog (`mix(lit, horizonCol, clamp(1.0 - exp(-k * t * t), 0.0, 1.0))`) before `tMax`. Use analytic plane intersection (`t = -ro.y / min(rd.y, -1e-4)`) for flat roads/water, **or** damped heightfield raymarching (`if (rd.y < 0.25)` skip, `<= 3` noise/ridged-FBM octaves, `t += max(0.08, (p.y - h) * 0.5)` with 2–3 binary-refinement steps, `<= 64` steps) so peaks never overshoot or band. Distance-scale perspective grid/line widths (`0.015 + 0.002 * t` or `fwidth`) to prevent horizon moiré. Scroll forward along `+Z` via `mod(u_time, 628.3185) * speed`; because host `u_angles.x` auto-drifts continuously, **never** orbit 360° in directional/horizon scenes—use bounded gentle sway (`sin(u_angles.x) * 0.35`) or omit `u_angles`.
      - `Overlays (ONLY if frame/HUD/border/webcam overlay requested)`: keep the center clean/dark (`vec3(0.0)`) so host camera compositing blends cleanly, **or** if declaring `u_cameraTex` (upright, sRGB, pre-mirrored—do NOT flip `x`), composite via `mix(cam, overlayCol, clamp(u_cameraOpacity, 0.0, 1.0) * mask)` when `u_cameraActive > 0.5` and render self-contained over dark void when `u_cameraActive < 0.5`.
      - Same max `${MAX_CUSTOM_GLSL_BYTES}` bytes, balanced delimiters, no unclosed `/*` comments, explicit floats, helper functions before `void main()`.
      - Same runtime safety guards (`pow(max(x, 1e-4), y)`, `max(d, 1e-4)`, `clamp(..., -1.0, 1.0)` for `asin`/`acos`, never `normalize(vec3(0.0))`), constant-bounded loops (`<= 48` 3D SDF steps, `<= 64` lightweight `<= 3`-octave heightfield steps) for smooth 30–60 FPS, and identical `FORBIDDEN:` line.
  - Update `buildRefinementMessages(description, options = {})` to select `CHARACTER_REFINEMENT_SYSTEM_PROMPT` vs. `SCENE_REFINEMENT_SYSTEM_PROMPT`.
  - Update `buildGenerationMessages(description, refinedDescription = "", options = {})` and `buildRepairMessages({ ..., promptMode })` to select `CHARACTER_SHADER_SYSTEM_PROMPT` vs. `SCENE_SHADER_SYSTEM_PROMPT`.
- **`src/llm/shader-llm-client.js`**:
  - Add optional `promptMode` to `RefineShaderPromptParams` and `refineShaderPrompt(...)`, forwarding `{ promptMode: sanitizeGenerationPromptMode(promptMode) }` to `buildRefinementMessages`.
  - Resolve `safePromptMode = sanitizeGenerationPromptMode(promptMode)` **before** Stage 1 inside `generateShader(...)` and pass it into `refineShaderPrompt`, `buildGenerationMessages`, and `buildRepairMessages`.
- **`src/avatar-settings.js`**:
  - Update self-contained `CUSTOM_PROMPT_MODES = Object.freeze(["character", "scene"])`, `@typedef {"character" | "scene"} CustomPromptMode`, and `DEFAULT_AVATAR_SETTINGS.custom.promptMode = "character"`. Legacy `"basic"` / `"detailed"` values sanitize cleanly to `"character"`.
- **`extension/popup.html` & `src/pwa/index.html`**:
  - Update `#custom-prompt-mode` label to `Avatar Type` and options to:
    - `<option value="character" selected>Character / Avatar</option>`
    - `<option value="scene">Scene / Background</option>` (covers scenes, backgrounds, and overlays while staying compact in the narrow extension popup)
  - Update `customMeta.promptMode` default in `src/pwa/index.html` from `"basic"` to `"character"`.
- **`src/custom-shader-panel.js`**:
  - Keep JSDoc aligned if any comments reference `"basic"` / `"detailed"` (runtime routing is already generic).
- **`SHADER_PROMPT.md`**:
  - Update architecture documentation to reflect the lean **Character / Avatar** vs. **Scene / Background / Overlay** prompt architecture (dropping Basic/Detailed sections).
- **`src/pwa/docs.html`** *(added during implementation sync)*: Update `#avatars`, `#custom-ai` keywords, and the **Avatar Type Modes** section from Basic/Detailed to Character / Avatar and Scene / Background.
- **Generated extension artifacts**:
  - Re-sync `extension/lib/*` and `extension/page-bridge.js` via `./build-extension.sh extension` (ensuring `extension/page-bridge.js` excludes all `src/llm/*` prompt constants).
- **Unit test updates**:
  - Update `tests/shader-prompt.test.js`, `tests/shader-llm-client.test.js`, `tests/avatar-settings.test.js`, `tests/custom-shader-panel.test.js`, `tests/popup-controller.test.js`, `tests/firefox-extension.test.js`, `tests/accessibility.test.js`, `tests/extension-package.test.js` (including popup `#custom-prompt-mode` markup assertion), `tests/docs-search.test.js` *(added during implementation sync)*, and `tests/src-jsdoc-contract.test.js` (plus regression verification of `tests/shader-contract.test.js`).

### Out of Scope

- Modifying the text of `CHARACTER_REFINEMENT_SYSTEM_PROMPT` or `CHARACTER_SHADER_SYSTEM_PROMPT` (they remain verbatim identical to the current `PROMPT_REFINEMENT_SYSTEM_PROMPT` and `BASIC_SHADER_SYSTEM_PROMPT`).
- Keeping or re-introducing `DETAILED_SHADER_GUIDANCE` or a Basic/Detailed mode toggle.
- Modifying `src/shaders/avatar-shaders.js`, `src/avatar-engine.js`, `src/shaders/custom-shader-validator.js`, `STARTER_AVATAR_PROMPTS`, `#custom-presets` chips, or `src/pwa/sw.js`.

## Ordered Steps

1. **Write/update failing unit tests first** across all 9 affected test files (TDD Red phase — see [shader-prompt-scene-generation-audit-tdd.plan.md](./shader-prompt-scene-generation-audit-tdd.plan.md)).
2. **Update `src/llm/shader-prompt.js`** (`GENERATION_PROMPT_MODES`, `DEFAULT_GENERATION_PROMPT_MODE`, `CHARACTER_REFINEMENT_SYSTEM_PROMPT` verbatim, `CHARACTER_SHADER_SYSTEM_PROMPT` verbatim, new lean `SCENE_REFINEMENT_SYSTEM_PROMPT` & `SCENE_SHADER_SYSTEM_PROMPT`, mode-aware `buildRefinementMessages` / `buildGenerationMessages` / `buildRepairMessages`).
3. **Update `src/llm/shader-llm-client.js`** so `refineShaderPrompt` and `generateShader` forward sanitized `promptMode` across all 3 stages (Refine, Generate, Repair).
4. **Update `src/avatar-settings.js`** (`CUSTOM_PROMPT_MODES = ["character", "scene"]`, `DEFAULT_AVATAR_SETTINGS.custom.promptMode = "character"`).
5. **Update `extension/popup.html` and `src/pwa/index.html`** (`#custom-prompt-mode` label & options, `customMeta.promptMode = "character"`), and update any stale JSDoc text in `src/custom-shader-panel.js`.
6. **Update `SHADER_PROMPT.md`** to document the lean Character vs. Scene / Background / Overlay architecture and updated budgets.
7. **Rebuild generated extension bundles and run static checks** (`./build-extension.sh extension`, `deno check`, `deno lint`, `deno fmt --check`).
8. **Hand off modified test files and exact `./test.sh` commands** for Luke to run manually (do NOT run unit tests automatically).

## Files / Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `src/llm/shader-prompt.js` | Edit | Drop Basic/Detailed exports; preserve verbatim Basic/Refine as Character prompts; add lean Scene/Background/Overlay Stage 1 + Stage 2/3 prompts |
| `src/llm/shader-llm-client.js` | Edit | Forward sanitized `promptMode` into Stage 1 `refineShaderPrompt` as well as Stage 2 generation and Stage 3 repair |
| `src/avatar-settings.js` | Edit | Switch self-contained `CUSTOM_PROMPT_MODES` to `["character", "scene"]` with default `"character"` (legacy `"basic"`/`"detailed"` sanitize to `"character"`) |
| `src/custom-shader-panel.js` | Edit (JSDoc only if needed) | Already forwards `promptMode` generically; keep JSDoc accurate |
| `extension/popup.html` | Edit | Relabel `#custom-prompt-mode` to `Avatar Type` with `Character / Avatar` and `Scene / Background` options |
| `src/pwa/index.html` | Edit | Relabel `#custom-prompt-mode` to `Avatar Type` with `Character / Avatar` and `Scene / Background` options; default `customMeta.promptMode` to `"character"` |
| `SHADER_PROMPT.md` | Edit | Document lean Character vs. Scene / Background / Overlay architecture, exports, and budgets |
| `extension/lib/*`, `extension/page-bridge.js` | Rebuild | Synced generated extension artifacts (`page-bridge.js` remains free of `src/llm/*`) |
| `tests/shader-prompt.test.js` | Edit | Verify verbatim Character prompts, lean Scene prompts, budgets, exclusions, legacy fallback, and message builders |
| `tests/shader-llm-client.test.js` | Edit | Verify Stage 1, Stage 2, and Stage 3 forward `"character"` / `"scene"` consistently |
| `tests/avatar-settings.test.js` | Edit | Verify `CUSTOM_PROMPT_MODES`, default `"character"`, legacy `"basic"`/`"detailed"` fallback, and JSON round-trip |
| `tests/custom-shader-panel.test.js` | Edit | Update `promptMode` test values to `"character"` / `"scene"` |
| `tests/popup-controller.test.js` | Edit | Update popup hydration/persistence/sync tests to `"character"` / `"scene"` |
| `tests/firefox-extension.test.js` | Edit | Update background routing tests to verify Character vs. Scene Stage 1/2/3 prompts |
| `tests/accessibility.test.js` | Edit | Assert `#custom-prompt-mode` label `Avatar Type` and options `Character / Avatar` / `Scene / Background` |
| `tests/extension-package.test.js` | Edit | Assert `extension/page-bridge.js` excludes all new `CHARACTER_*` and `SCENE_*` prompt constants |
| `tests/src-jsdoc-contract.test.js` | Edit | Update expected exports/typedefs for `src/llm/shader-prompt.js` |
| `tests/shader-contract.test.js` | Regression check | Confirm `index.html` bindings and profile sync assertions remain valid |

*(Note: `src/extension/popup-controller.js` and `extension/background.js` already route `promptMode` generically without hardcoding `"basic"`/`"detailed"`.)*

## Edge Cases & Pitfalls to Account For

- **Verbatim preservation of Character prompts**: Do NOT alter a single rule in `CHARACTER_REFINEMENT_SYSTEM_PROMPT` or `CHARACTER_SHADER_SYSTEM_PROMPT`.
- **No Detailed-prompt bloat creeping into Scene prompt**: Assert `SCENE_SHADER_SYSTEM_PROMPT` omits Detailed-only constraints (`0.28..0.42`, `Privacy Blur`, `\bACES\b`, `VP8/VP9/H.264`, `layerAlpha = 0.0`, `non-revolving`, `fbm/fog/grain`) and omits facial-SDF rules (`Facial SDFs`, `q - vec2(0.32, 0.12)*R`).
- **Legacy settings & JSON profile compatibility**: Old saved settings or imported JSON profiles with `promptMode: "basic"` or `"detailed"` must sanitize cleanly to `"character"` without throwing.
- **No `src/llm/*` leakage into `extension/page-bridge.js`**: Keep `CUSTOM_PROMPT_MODES` self-contained in `src/avatar-settings.js`.
- **Stage 1 exclusions**: Neither `CHARACTER_REFINEMENT_SYSTEM_PROMPT` nor `SCENE_REFINEMENT_SYSTEM_PROMPT` contains `STAGE2_ONLY_PATTERNS` (`WebRTC`, `Privacy Blur`, `u_cameraOpacity`, `VP8/VP9/H.264`, `Reduced Motion`, `complete screen takeover`).
- **Stage 1 + Stage 2 + Stage 3 consistency**: `generateShader` must resolve `safePromptMode` **before** Stage 1 so Refine, Generate, static-validation auto-repair, and GPU compile repair all use the exact same mode (`"character"` or `"scene"`).
- **Do not touch `src/pwa/sw.js`**: `response.type === "basic"` is Fetch API semantics, not a prompt mode.

## Verification

### Static Checks (during implementation)

```bash
./build-extension.sh extension
deno check src/llm/shader-prompt.js src/llm/shader-llm-client.js src/avatar-settings.js src/custom-shader-panel.js
deno lint src/llm/shader-prompt.js src/llm/shader-llm-client.js src/avatar-settings.js tests/shader-prompt.test.js tests/shader-llm-client.test.js tests/avatar-settings.test.js tests/custom-shader-panel.test.js tests/popup-controller.test.js tests/firefox-extension.test.js tests/accessibility.test.js tests/extension-package.test.js tests/src-jsdoc-contract.test.js
deno fmt --check src/llm/shader-prompt.js src/llm/shader-llm-client.js src/avatar-settings.js tests/shader-prompt.test.js tests/shader-llm-client.test.js tests/avatar-settings.test.js tests/custom-shader-panel.test.js tests/popup-controller.test.js tests/firefox-extension.test.js tests/accessibility.test.js tests/extension-package.test.js tests/src-jsdoc-contract.test.js
```

### Automated Unit Tests (run manually by Luke)

```bash
./test.sh --check tests/shader-prompt.test.js tests/shader-llm-client.test.js tests/avatar-settings.test.js tests/custom-shader-panel.test.js tests/popup-controller.test.js tests/firefox-extension.test.js tests/accessibility.test.js tests/extension-package.test.js tests/shader-contract.test.js tests/src-jsdoc-contract.test.js
```

Full suite:

```bash
./test.sh --check
```

### Manual Visual / LLM Evaluation Checks

1. **Scene / Background** with a Sonic Highway / Synthwave Canyon prompt and a non-synthwave vista (e.g., `"bioluminescent ocean waves under an aurora sky"`): verify sky + crop-safe horizon landmark + damped heightfield terrain without banding + distance-AA wireframe grid + smooth exponential fog + forward travel that does **not** spin sideways from `u_angles.x` auto-drift + live `u_audioTex` FFT/waveform reactivity.
2. **Overlay** prompt (e.g., `"minimalist glowing corner HUD frame with pulsing audio bars"`): verify open dark center for clean host camera compositing (Camera ON & OFF), plus direct `u_cameraTex` overlay when explicitly requested.
3. **Character / Avatar** regression with `"Neon Fox"` and `"cyberpunk cat head mask"`: verify identical quality to current Basic mode—symmetric high-contrast facial SDFs and unmistakable voice reactivity.
4. **Legacy profile import & persistence**: import an older JSON profile with `"promptMode": "basic"` or `"detailed"` and confirm it loads cleanly as `"character"`, and verify switching to `"scene"` persists across reload/popup reopen and exports/imports cleanly.
