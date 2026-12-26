# Simplify Scene System Prompts & Rename Avatar Type to Scene / Overlay Plan

## Goal

Streamline `SCENE_REFINEMENT_SYSTEM_PROMPT` and `SCENE_SHADER_SYSTEM_PROMPT` in `src/llm/shader-prompt.js` to commit unambiguously to **full-frame procedural scenes** with deep dark skies/voids that layer cleanly over optional camera video via the host compositor (`COMPOSITE_FRAGMENT_SHADER`), removing confusing `"background"` wording and `"overlay"` / `u_cameraTex` branching. Rename the UI dropdown label from `"Scene / Background"` to `"Scene / Overlay"` across the extension popup, web PWA, and documentation.

## Why This Change Matters

- The extension does **not** perform person-segmentation virtual background replacement. When Camera is **off** (default), the shader is the full video feed; when Camera is **on**, `COMPOSITE_FRAGMENT_SHADER` composites the shader **on top of** the camera feed using the user's selected Blend Mode (`Screen`, `Additive`, `Luma Key`, `Normal`, `Overlay`) and `Shader Opacity`.
- Removing the `Overlays (ONLY if ... OR with u_cameraTex ...)` branch eliminates dual-layout confusion for smaller LLMs and prevents generated scene shaders from declaring `u_cameraTex` (which sets `customHandlesCamera = true` in `src/avatar-engine.js` and bypasses the host Blend Mode picker).

## Scope

### In Scope

- **`src/llm/shader-prompt.js`**:
  - Update `SCENE_REFINEMENT_SYSTEM_PROMPT` (and its JSDoc summary) to focus solely on cohesive full-frame procedural scenes with deep dark skies/voids and vivid glowing elements (removing `"animated background"`, `"edge-framed overlay"`, `"For scenes/backgrounds ... For overlays/HUDs/frames ..."`, and `"HUD"` references) while preserving:
    - 4 clean depth layers (sky/stars/clouds, bold horizon focal landmark, perspective ground/road/water or sculpted terrain, smooth horizon fog)
    - Small call-tile legibility (`1:1`, `4:3`, `16:9`)
    - Lightweight craft (`<= 3 ridged/FBM octaves`, distance-scaled anti-aliased lines)
    - Continuous smooth idle motion + spatial audio reactivity and `>3 Hz` temporal safety
    - No unrequested faces, plain-text only output, and `< 1900` char budget
  - Update `SCENE_SHADER_SYSTEM_PROMPT` (and its JSDoc summary) to focus solely on full-frame procedural scenes (`Scene Craft & Layer Compositing`), explicitly instructing deep dark skies/negative space (not washed-out gray/white) and omitting `u_cameraTex` so the host compositor blends cleanly over optional camera video. Remove `"background"`, `"Scene & Background Craft"`, `"HUD bars"`, and the `"Overlays (ONLY if ... OR with u_cameraTex ...)"` branch while preserving:
    - Core WebGL2 GLSL ES 3.00 contract rules and `TYPED_UNIFORM_LIST`
    - `REQUIRED VOICE REACTIVITY` and `u_audioTex` row layout (`y=0.25` FFT, `y=0.75` waveform)
    - Analytic plane / damped heightfield raymarching (`<= 3` octaves, `<= 64` steps, binary refinement)
    - Distance-scaled anti-moiré grids, exponential fog, `+Z` scrolling, and `u_angles.x` auto-drift guard
    - Runtime safety guards, single `FORBIDDEN:` line, and `< 3800` char budget
- **`extension/popup.html` & `src/pwa/index.html`**:
  - Rename `<option value="scene">Scene / Background</option>` to `<option value="scene">Scene / Overlay</option>`.
- **`src/pwa/docs.html`**:
  - Rename **Scene / Background** to **Scene / Overlay** in `#avatars` and `#custom-ai`.
  - Update the `#custom-ai` mode description to reflect full-frame procedural scenes with deep dark skies/voids that stand alone or layer cleanly over optional camera video via host Blend Modes.
  - Keep `#custom-ai` `data-keywords` covering `character`, `scene`, `background`, and `overlay` so users searching any of those terms still find the section.
- **`SHADER_PROMPT.md`**:
  - Update the `"scene"` label to `Scene / Overlay`, update Stage 1 & Stage 2 scene prompt summaries/sections to match the streamlined full-frame scene + host-compositor-friendly contract, and refresh recorded character counts.
- **Generated extension artifacts**:
  - Rebuild `extension/lib/*` and `extension/page-bridge.js` via `./build-extension.sh extension`.
- **Unit tests**:
  - Update `tests/shader-prompt.test.js`, `tests/accessibility.test.js`, `tests/extension-package.test.js`, and `tests/docs-search.test.js` (plus regression verification on `tests/src-jsdoc-contract.test.js`).

### Out of Scope

- Changing `CHARACTER_REFINEMENT_SYSTEM_PROMPT`, `CHARACTER_SHADER_SYSTEM_PROMPT`, `GENERATION_PROMPT_MODES` (`["character", "scene"]`), `DEFAULT_GENERATION_PROMPT_MODE`, `STARTER_AVATAR_PROMPTS`, `src/avatar-settings.js`, `src/avatar-engine.js`, `src/shaders/*`, or `src/custom-shader-panel.js`.
- Adding a third `"overlay"` mode.
- Running unit tests automatically (per Luke's Coding Harness, Luke runs unit tests manually).

## Ordered Steps

1. **Write/update failing unit tests first** across `tests/shader-prompt.test.js`, `tests/accessibility.test.js`, `tests/extension-package.test.js`, and `tests/docs-search.test.js` (TDD Red phase — see [simplify-scene-prompts-and-overlay-label-tdd.plan.md](./simplify-scene-prompts-and-overlay-label-tdd.plan.md)).
2. **Update `src/llm/shader-prompt.js`**: streamline `SCENE_REFINEMENT_SYSTEM_PROMPT` and `SCENE_SHADER_SYSTEM_PROMPT` (and their JSDoc comments) to commit to full-frame procedural scenes with deep dark skies/voids and host-compositor layering (omitting `u_cameraTex`).
3. **Update UI & docs labels**: rename `Scene / Background` to `Scene / Overlay` in `extension/popup.html`, `src/pwa/index.html`, and `src/pwa/docs.html` (updating the `#custom-ai` mode description while preserving search keywords).
4. **Sync `SHADER_PROMPT.md`**: update the `"scene"` label, Stage 1 & Stage 2 scene prompt documentation, and recorded character counts.
5. **Rebuild extension bundles and run static checks**: run `./build-extension.sh extension`, `deno check`, `deno lint`, and `deno fmt --check`.
6. **Hand off modified test files and exact `./test.sh` commands** for Luke to run manually (do NOT run unit tests automatically).

## Files / Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `src/llm/shader-prompt.js` | Edit | Streamline `SCENE_REFINEMENT_SYSTEM_PROMPT` and `SCENE_SHADER_SYSTEM_PROMPT` to full-frame procedural scenes with dark skies/voids and omit `u_cameraTex` |
| `extension/popup.html` | Edit | Rename `<option value="scene">` label to `Scene / Overlay` |
| `src/pwa/index.html` | Edit | Rename `<option value="scene">` label to `Scene / Overlay` |
| `src/pwa/docs.html` | Edit | Rename `Scene / Background` to `Scene / Overlay` and update `#custom-ai` description (keeping search keywords) |
| `SHADER_PROMPT.md` | Edit | Sync scene label, Stage 1 & Stage 2 scene prompt docs, and char counts |
| `extension/lib/*`, `extension/page-bridge.js` | Rebuild | Sync generated extension bundles via `./build-extension.sh extension` |
| `tests/shader-prompt.test.js` | Edit | Update `SPT-2` and `SPT-3` positive & anti-branching assertions for streamlined scene prompts |
| `tests/accessibility.test.js` | Edit | Expect `Scene / Overlay` option in `src/pwa/index.html` and no `Scene / Background` |
| `tests/extension-package.test.js` | Edit | Expect `Scene / Overlay` option in `extension/popup.html` and no `Scene / Background` |
| `tests/docs-search.test.js` | Edit | Expect `Scene / Overlay` (and not `Scene / Background`) in `src/pwa/docs.html` `#custom-ai` |

## Edge Cases & Pitfalls to Account For

- **Preserve `TYPED_UNIFORM_LIST` while omitting `u_cameraTex` in practice**: `SCENE_SHADER_SYSTEM_PROMPT` must still interpolate `TYPED_UNIFORM_LIST` so the `CUSTOM_SHADER_UNIFORMS` contract test stays intact, while explicitly instructing the LLM **not** to declare `u_cameraTex` in scene shaders so the host `COMPOSITE_FRAGMENT_SHADER` keeps Blend Mode control.
- **Keep Stage 1 free of Stage 2-only terms**: `SCENE_REFINEMENT_SYSTEM_PROMPT` must not mention `WebRTC`, `Privacy Blur`, `u_cameraOpacity`, `VP8/VP9/H.264`, `Reduced Motion`, or `complete screen takeover` (verified by `STAGE2_ONLY_PATTERNS` in `SPT-2`).
- **Keep docs search discoverable**: Retain `background` and `overlay` alongside `character` and `scene` in `#custom-ai` `data-keywords` so users searching old terms still land on `#custom-ai` and `tests/docs-search.test.js` keyword assertions stay green.
- **Preserve JSDoc and bundle isolation**: Maintain existing export JSDoc contracts (`tests/src-jsdoc-contract.test.js`) and ensure `extension/page-bridge.js` never bundles `src/llm/*`.

## Verification

### Static Checks (during implementation)

```bash
./build-extension.sh extension
deno check src/llm/shader-prompt.js tests/shader-prompt.test.js tests/accessibility.test.js tests/extension-package.test.js tests/docs-search.test.js tests/src-jsdoc-contract.test.js
deno lint src/llm/shader-prompt.js tests/shader-prompt.test.js tests/accessibility.test.js tests/extension-package.test.js tests/docs-search.test.js
deno fmt --check src/llm/shader-prompt.js tests/shader-prompt.test.js tests/accessibility.test.js tests/extension-package.test.js tests/docs-search.test.js
```

### Automated Unit Tests (run manually by Luke)

```bash
./test.sh --check tests/shader-prompt.test.js tests/accessibility.test.js tests/extension-package.test.js tests/docs-search.test.js tests/src-jsdoc-contract.test.js
```

Full suite:

```bash
./test.sh --check
```

### Manual UI Checks

1. Open the extension popup (`Custom` tab) and web PWA (`src/pwa/index.html#custom`): confirm the **Avatar Type** dropdown displays **Character / Avatar** and **Scene / Overlay**.
2. Generate a shader in **Scene / Overlay** mode (e.g., `Neon Highway` or `Aurora Ocean`): confirm the output is a full-frame scene with deep dark sky/void space and does **not** declare `u_cameraTex`.
3. Enable Camera with Privacy Blur and switch Blend Modes (`Screen`, `Additive`, `Luma Key`, `Normal`, `Overlay`): confirm the generated scene composites cleanly as a layer over the camera feed.
