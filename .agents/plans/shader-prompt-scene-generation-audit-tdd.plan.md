# Character vs. Scene / Background / Overlay Shader Prompt — TDD Implementation Plan

> Specification / natural-language plan: [shader-prompt-scene-generation-audit.plan.md](./shader-prompt-scene-generation-audit.plan.md)

## Goal

Implement [shader-prompt-scene-generation-audit.plan.md](./shader-prompt-scene-generation-audit.plan.md) using strict **Red -> Green -> Refactor** TDD so `basic` / `detailed` and `DETAILED_SHADER_GUIDANCE` are dropped, the proven current `PROMPT_REFINEMENT_SYSTEM_PROMPT` and `BASIC_SHADER_SYSTEM_PROMPT` are preserved **verbatim** as the `"character"` prompts, and a separate lean `"scene"` prompt pair is added for **scenes, backgrounds, and overlays** across Stage 1, Stage 2, and Stage 3.

## Scope

### In Scope

- `src/llm/shader-prompt.js`
- `src/llm/shader-llm-client.js`
- `src/avatar-settings.js`
- `src/custom-shader-panel.js` (JSDoc alignment if needed)
- `extension/popup.html`, `src/pwa/index.html`, & `src/pwa/docs.html` *(added during implementation sync)*
- `SHADER_PROMPT.md`
- `extension/lib/*` & `extension/page-bridge.js` (rebuilt via `./build-extension.sh extension`)
- Test files:
  - `tests/shader-prompt.test.js`
  - `tests/shader-llm-client.test.js`
  - `tests/avatar-settings.test.js`
  - `tests/custom-shader-panel.test.js`
  - `tests/popup-controller.test.js`
  - `tests/firefox-extension.test.js`
  - `tests/accessibility.test.js`
  - `tests/extension-package.test.js` (including popup `#custom-prompt-mode` markup assertion)
  - `tests/docs-search.test.js` *(added during implementation sync)*
  - `tests/src-jsdoc-contract.test.js`
  - `tests/shader-contract.test.js` (regression check)

### Out of Scope

- Altering the wording of `CHARACTER_REFINEMENT_SYSTEM_PROMPT` or `CHARACTER_SHADER_SYSTEM_PROMPT` (verbatim copies of current `PROMPT_REFINEMENT_SYSTEM_PROMPT` and `BASIC_SHADER_SYSTEM_PROMPT`).
- Keeping or re-introducing `DETAILED_SHADER_GUIDANCE` or a Basic/Detailed toggle.
- Modifying `src/shaders/avatar-shaders.js`, `src/avatar-engine.js`, `src/shaders/custom-shader-validator.js`, `STARTER_AVATAR_PROMPTS`, `#custom-presets` chips, or `src/pwa/sw.js`.
- Running unit tests automatically (per Luke's Coding Harness, Luke runs unit tests manually).

---

## Requirements Traceability Matrix

| ID | Requirement / Behavior | TDD Phase | Source File(s) | Target Test File(s) |
| --- | --- | --- | --- | --- |
| `CSP-1` | `GENERATION_PROMPT_MODES` (`["character", "scene"]`), `DEFAULT_GENERATION_PROMPT_MODE` (`"character"`), `sanitizeGenerationPromptMode` (with legacy `"basic"`/`"detailed"` fallback to `"character"`), and removal of `BASIC_SHADER_SYSTEM_PROMPT`, `DETAILED_SHADER_GUIDANCE`, `PROMPT_REFINEMENT_SYSTEM_PROMPT`, `SHADER_SYSTEM_PROMPT` | Phase 1 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js`, `tests/src-jsdoc-contract.test.js` |
| `CSP-2` | Dedicated Stage 1 prompts — `CHARACTER_REFINEMENT_SYSTEM_PROMPT` (verbatim current `PROMPT_REFINEMENT_SYSTEM_PROMPT`, `< 1900` chars) and `SCENE_REFINEMENT_SYSTEM_PROMPT` (`< 1900` chars, scenes/backgrounds/overlays) + mode-aware `buildRefinementMessages(desc, { promptMode })` with Stage 2 exclusions and zero cross-contamination | Phase 1 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js` |
| `CSP-3` | `CHARACTER_SHADER_SYSTEM_PROMPT` (verbatim current `BASIC_SHADER_SYSTEM_PROMPT`, `< 3600` chars), preserving all existing `SPT-6` contract and Detailed-exclusion assertions unchanged | Phase 2 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js` |
| `CSP-4` | Lean `SCENE_SHADER_SYSTEM_PROMPT` (`< 3800` chars) sharing the Basic-style GLSL ES 3.00 contract, `REQUIRED VOICE REACTIVITY` + `u_audioTex` layout (`y=0.25` FFT, `y=0.75` waveform `(r - 0.5) * 2.0`, `[0.01, 0.99]`), `Scene & Background Craft` (depth layers, analytic plane / damped `<= 3`-octave heightfield + binary refinement + `<= 64` steps, distance-scaled AA grid, exponential fog, forward `+Z` travel + `u_angles.x` auto-drift guard), conditional `Overlays` guidance, math safety guards, single `FORBIDDEN:` line, zero facial-SDF rules, and zero Detailed-only bloat; plus mode-aware `buildGenerationMessages` / `buildRepairMessages` and lean combined boilerplate budgets (`combinedCharacter < 5800`, `combinedScene < 6000`) | Phase 2 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js` |
| `CSP-5` | Stage 1, Stage 2, and Stage 3 `promptMode` routing in `refineShaderPrompt` and `generateShader` | Phase 3 | `src/llm/shader-llm-client.js` | `tests/shader-llm-client.test.js` |
| `CSP-6` | Self-contained `CUSTOM_PROMPT_MODES = ["character", "scene"]` and `DEFAULT_AVATAR_SETTINGS.custom.promptMode = "character"` with legacy `"basic"`/`"detailed"` fallback | Phase 4 | `src/avatar-settings.js` | `tests/avatar-settings.test.js` |
| `CSP-7` | UI dropdown (`Avatar Type`: `Character / Avatar` / `Scene / Background`) & controller/background integration | Phase 5 | `extension/popup.html`, `src/pwa/index.html`, `src/custom-shader-panel.js` | `tests/accessibility.test.js`, `tests/custom-shader-panel.test.js`, `tests/popup-controller.test.js`, `tests/firefox-extension.test.js`, `tests/shader-contract.test.js` |
| `CSP-8` | Docs sync (`SHADER_PROMPT.md`), extension rebuild (`extension/lib/*`, `extension/page-bridge.js`), `page-bridge.js` LLM-exclusion assertions, JSDoc export contract, and static checks | Phase 6 | `SHADER_PROMPT.md`, `extension/lib/*`, `extension/page-bridge.js` | `tests/extension-package.test.js`, `tests/src-jsdoc-contract.test.js` |

---

## TDD Workflow & Harness Rules

1. **Red**: Update/write failing deterministic `Deno.test` assertions for each phase before editing production code.
2. **Green**: Apply the smallest clean source edit satisfying the assertions, keeping `CHARACTER_REFINEMENT_SYSTEM_PROMPT` and `CHARACTER_SHADER_SYSTEM_PROMPT` verbatim unchanged.
3. **Refactor**: Keep Scene prompt copy crisp, non-redundant, and inside the lean Basic-parity budgets without introducing Detailed-prompt bloat or file header comments.
4. **Manual Test Execution**: Per Luke's Coding Harness, do **not** run `deno test` or `./test.sh`; report modified test files and exact commands for Luke to run manually.

---

## Ordered Phased TDD Implementation Steps

### Phase 1: Prompt Modes & Dedicated Stage 1 Prompts (`CSP-1`, `CSP-2`)

**Target Source**: `src/llm/shader-prompt.js`
**Target Tests**: `tests/shader-prompt.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `GENERATION_PROMPT_MODES` is frozen `["character", "scene"]` and `DEFAULT_GENERATION_PROMPT_MODE === "character"`.
  - Assert `sanitizeGenerationPromptMode("character") === "character"` and `sanitizeGenerationPromptMode("scene") === "scene"`.
  - Assert `buildRefinementMessages(desc)` defaults to `CHARACTER_REFINEMENT_SYSTEM_PROMPT`; `{ promptMode: "character" }` selects `CHARACTER_REFINEMENT_SYSTEM_PROMPT`; `{ promptMode: "scene" }` selects `SCENE_REFINEMENT_SYSTEM_PROMPT`.
  - Assert all existing `SPT-2` assertions pass verbatim against `CHARACTER_REFINEMENT_SYSTEM_PROMPT` (`< 1900` chars).
  - Assert `SCENE_REFINEMENT_SYSTEM_PROMPT` (`< 1900` chars) covers 4 clean depth layers (sky, bold horizon focal landmark legible at `1:1`/`4:3`/`16:9` call-tile sizes, perspective ground/road/water or sculpted terrain, smooth horizon fog), overlay/HUD framing with open dark center, `<= 3`-octave heightfield/analytic plane craft, distance-scaled AA lines, zero raw grain/static, smooth continuous idle travel/ambient motion, spatial voice reactivity, `<= 3 Hz` photosensitivity limits, plain-text constraint, and prompt-injection boundary.
- **Sad / legacy / anti-cross-contamination paths**:
  - Assert legacy values (`"basic"`, `"detailed"`) and invalid values (`""`, `"CHARACTER"`, `" scene "`, `null`, `undefined`, `123`, `{}`) sanitize to `"character"`.
  - Assert `SCENE_REFINEMENT_SYSTEM_PROMPT` excludes facial-SDF geometry traits (`snout, brows, whiskers`, `both ears anchored`) and says not to add unrequested faces/characters/masks.
  - Assert neither Stage 1 prompt nor `buildRefinementMessages(...).user` contains any `STAGE2_ONLY_PATTERNS` (`WebRTC`, `Privacy Blur`, `u_cameraOpacity`, `VP8/VP9/H.264`, `Reduced Motion`, `complete screen takeover`).
  - Preserve `<user_prompt>` tag-stripping, truncation, and `null`/`undefined`/non-string input tests.

#### Green — Implementation Changes
- Update `GENERATION_PROMPT_MODES`, `DEFAULT_GENERATION_PROMPT_MODE`, `GenerationPromptMode`, and add `RefinementMessageOptions`.
- Rename `PROMPT_REFINEMENT_SYSTEM_PROMPT` verbatim to `CHARACTER_REFINEMENT_SYSTEM_PROMPT`.
- Add lean `SCENE_REFINEMENT_SYSTEM_PROMPT`.
- Update `buildRefinementMessages(description, options = {})` to select via `sanitizeGenerationPromptMode(options?.promptMode)`.

---

### Phase 2: Verbatim Character Prompt, Lean Scene Prompt & Mode-Aware Builders (`CSP-3`, `CSP-4`)

**Target Source**: `src/llm/shader-prompt.js`
**Target Tests**: `tests/shader-prompt.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert all existing `SPT-6` contract and Detailed-exclusion assertions pass verbatim against `CHARACTER_SHADER_SYSTEM_PROMPT` (`< 3600` chars).
  - Assert `SCENE_SHADER_SYSTEM_PROMPT` (`< 3800` chars) includes:
    - Core GLSL ES 3.00 contract (`#version 300 es`, `precision highp float;`, `out vec4 fragColor;`, `void main()`, `fragColor = vec4(clamp(finalCol, 0.0, 1.0), 1.0);`, `gl_FragCoord.xy`, zero `in` varyings, `TYPED_UNIFORM_LIST` from `CUSTOM_SHADER_UNIFORMS`, `MAX_CUSTOM_GLSL_BYTES`, balanced delimiters, no unclosed `/*`, `float(i)`, helper functions before `void main()`).
    - `REQUIRED VOICE REACTIVITY` (`audioOn`, `voice` formula) plus explicit `u_audioTex` row layout (`u` in `[0.01, 0.99]`, `y=0.25` FFT `0..1`, `y=0.75` waveform decoded via `(texture(u_audioTex, vec2(u, 0.75)).r - 0.5) * 2.0`) and spatial scene/overlay audio mapping.
    - `Scene & Background Craft`: 4-layer depth order, analytic plane intersection (`-ro.y / min(rd.y, -1e-4)`) or damped heightfield raymarching (`rd.y < 0.25`, `max(0.08, ... * 0.5)`, `<= 3` noise/ridged-FBM octaves, binary hit refinement, `<= 64` steps), distance-scaled AA grid/lines (`0.015 + 0.002 * t` or `fwidth`), exponential horizon fog (`1.0 - exp(...)`), forward travel along `+Z` via `mod(u_time, 628.3185)`, and `u_angles.x` auto-drift guard (bounded sway `sin(u_angles.x)` or omit `u_angles`, never 360° orbit).
    - Conditional `Overlays (ONLY if frame/HUD/border/webcam overlay requested)`: open dark center (`vec3(0.0)`) for host camera compositing, OR direct `u_cameraTex` compositing via `mix(cam, overlayCol, clamp(u_cameraOpacity, 0.0, 1.0) * mask)` when `u_cameraActive > 0.5` (upright, sRGB, pre-mirrored—do NOT flip `x`).
    - Same math safety guards (`pow(max(x, 1e-4), y)`, `max(d, 1e-4)`, `clamp(..., -1.0, 1.0)` for `asin`/`acos`, never `normalize(vec3(0.0))`), constant-bounded loops (`<= 48` 3D SDF, `<= 64` heightfield), and identical single `FORBIDDEN:` line.
  - Assert `buildGenerationMessages` and `buildRepairMessages` select `CHARACTER_SHADER_SYSTEM_PROMPT` for `"character"` (and omitted/legacy/invalid modes) and `SCENE_SHADER_SYSTEM_PROMPT` for `"scene"`.
- **Sad / anti-bloat / anti-cross-contamination / budget paths**:
  - Assert `combinedCharacter < 5800` and `combinedScene < 6000`.
  - Assert `SCENE_SHADER_SYSTEM_PROMPT` excludes Detailed-only constraints (`/0\.28\.\.0\.42/`, `/Privacy Blur/i`, `/\bACES\b/`, `/VP8\/VP9\/H\.264/`, `/layerAlpha = 0\.0/`, `/non-revolving/i`, `/fbm\/fog\/grain/i`) and facial-SDF rules (`/Facial SDFs/i`, `/q - vec2\(0\.32, 0\.12\)\*R/`).
  - Assert `(SCENE_SHADER_SYSTEM_PROMPT.match(/FORBIDDEN:/g) ?? []).length === 1` and `(CHARACTER_SHADER_SYSTEM_PROMPT.match(/FORBIDDEN:/g) ?? []).length === 1`.
  - Preserve delimiter hardening, UTF-8 byte truncation, and invalid `attempt`/`null` input assertions for `buildGenerationMessages` and `buildRepairMessages`.

#### Green — Implementation Changes
- Rename `BASIC_SHADER_SYSTEM_PROMPT` verbatim to `CHARACTER_SHADER_SYSTEM_PROMPT`.
- Remove `DETAILED_SHADER_GUIDANCE` and `SHADER_SYSTEM_PROMPT`.
- Add lean `SCENE_SHADER_SYSTEM_PROMPT` and wire `buildGenerationMessages` / `buildRepairMessages`.

---

### Phase 3: Stage 1–3 Prompt Mode Routing in LLM Client (`CSP-5`)

**Target Source**: `src/llm/shader-llm-client.js`
**Target Tests**: `tests/shader-llm-client.test.js`

#### Red — Tests to Write First
- Assert `refineShaderPrompt({ ..., promptMode: "scene" })` sends `SCENE_REFINEMENT_SYSTEM_PROMPT` and omitted/invalid/`"basic"`/`"detailed"` sends `CHARACTER_REFINEMENT_SYSTEM_PROMPT`.
- Assert `generateShader({ ..., promptMode: "scene" })` sends `SCENE_REFINEMENT_SYSTEM_PROMPT` for Stage 1 and `SCENE_SHADER_SYSTEM_PROMPT` for Stage 2 (and Stage 3 repair).
- Assert `generateShader({ ..., promptMode: "character" })` (and omitted/legacy/invalid) sends `CHARACTER_REFINEMENT_SYSTEM_PROMPT` for Stage 1 and `CHARACTER_SHADER_SYSTEM_PROMPT` for Stage 2 (and Stage 3 repair).
- Assert `generateShader` with `repairContext` skips Stage 1 and forwards `"scene"` vs. `"character"` to `buildRepairMessages`.

#### Green — Implementation Changes
- Add optional `promptMode` to `RefineShaderPromptParams` and `refineShaderPrompt(...)`, forwarding `{ promptMode: sanitizeGenerationPromptMode(promptMode) }` to `buildRefinementMessages`.
- In `generateShader(...)`, compute `const safePromptMode = sanitizeGenerationPromptMode(promptMode);` **before** Stage 1 and forward `promptMode: safePromptMode` into `refineShaderPrompt(...)`, `buildGenerationMessages`, and `buildRepairMessages`.

---

### Phase 4: Settings Schema & Legacy Migration (`CSP-6`)

**Target Source**: `src/avatar-settings.js`
**Target Tests**: `tests/avatar-settings.test.js`

#### Red — Tests to Write First
- Assert `CUSTOM_PROMPT_MODES` is frozen `["character", "scene"]` and `DEFAULT_AVATAR_SETTINGS.custom.promptMode === "character"`.
- Assert `sanitizeAvatarSettings` accepts `"character"` and `"scene"`, and maps legacy `"basic"` / `"detailed"` and invalid values cleanly to `"character"`.
- Assert `mergeAvatarSettings`, `serializeAvatarSettings`, and `parseAvatarSettings` round-trip `"character"` and `"scene"` and migrate legacy JSON profiles cleanly to `"character"`.

#### Green — Implementation Changes
- Update `CUSTOM_PROMPT_MODES`, `CustomPromptMode` typedef, and `DEFAULT_AVATAR_SETTINGS.custom.promptMode` in `src/avatar-settings.js` without importing `src/llm/*`.

---

### Phase 5: UI Dropdown & Controller/Background Integration (`CSP-7`)

**Target Sources**: `extension/popup.html`, `src/pwa/index.html`, `src/custom-shader-panel.js`
**Target Tests**: `tests/accessibility.test.js`, `tests/custom-shader-panel.test.js`, `tests/popup-controller.test.js`, `tests/firefox-extension.test.js`, `tests/shader-contract.test.js`

#### Red — Tests to Write First
- `tests/accessibility.test.js`: assert `<label for="custom-prompt-mode">Avatar Type</label>` with `<option value="character" selected>Character / Avatar</option>` and `<option value="scene">Scene / Background</option>` in both `extension/popup.html` and `src/pwa/index.html`.
- `tests/custom-shader-panel.test.js`: update `promptMode` forwarding, busy-locking, default, and fallback tests to `"character"` / `"scene"` (including legacy `"basic"`/`"detailed"` falling back to `"character"`).
- `tests/popup-controller.test.js`: update hydration, persistence, generate/repair forwarding, storage-change sync, and Reset Defaults tests to `"character"` / `"scene"`.
- `tests/firefox-extension.test.js`: update `background.js` routing assertions so `"character"` sends `CHARACTER_REFINEMENT_SYSTEM_PROMPT` + `CHARACTER_SHADER_SYSTEM_PROMPT` and `"scene"` sends `SCENE_REFINEMENT_SYSTEM_PROMPT` + `SCENE_SHADER_SYSTEM_PROMPT` across Stage 1, Stage 2, and Stage 3 repair.
- `tests/shader-contract.test.js`: verify `index.html` bindings and profile sync assertions continue passing.

#### Green — Implementation Changes
- Update `#custom-prompt-mode` label and options in `extension/popup.html` and `src/pwa/index.html`, and change `customMeta.promptMode` default in `src/pwa/index.html` to `"character"`.
- Update any stale `"basic"` / `"detailed"` JSDoc comments in `src/custom-shader-panel.js`.

---

### Phase 6: Docs Sync, Extension Rebuild, Package/JSDoc Contracts & Static Checks (`CSP-8`)

**Target Files**: `SHADER_PROMPT.md`, `extension/lib/*`, `extension/page-bridge.js`
**Target Tests**: `tests/extension-package.test.js`, `tests/src-jsdoc-contract.test.js`

1. Update `tests/extension-package.test.js` so `extension/page-bridge.js` is asserted free of `CHARACTER_REFINEMENT_SYSTEM_PROMPT`, `SCENE_REFINEMENT_SYSTEM_PROMPT`, `CHARACTER_SHADER_SYSTEM_PROMPT`, and `SCENE_SHADER_SYSTEM_PROMPT`.
2. Update `tests/src-jsdoc-contract.test.js` to list `RefinementMessageOptions`, `CHARACTER_REFINEMENT_SYSTEM_PROMPT`, `SCENE_REFINEMENT_SYSTEM_PROMPT`, `CHARACTER_SHADER_SYSTEM_PROMPT`, and `SCENE_SHADER_SYSTEM_PROMPT`, removing obsolete Basic/Detailed constant entries.
3. Update `SHADER_PROMPT.md` to match the lean Character vs. Scene / Background / Overlay architecture and budgets.
4. Rebuild extension bundles:
   ```bash
   ./build-extension.sh extension
   ```
5. Run static checks only (do **not** run unit tests):
   ```bash
   deno check src/llm/shader-prompt.js src/llm/shader-llm-client.js src/avatar-settings.js src/custom-shader-panel.js
   deno lint src/llm/shader-prompt.js src/llm/shader-llm-client.js src/avatar-settings.js tests/shader-prompt.test.js tests/shader-llm-client.test.js tests/avatar-settings.test.js tests/custom-shader-panel.test.js tests/popup-controller.test.js tests/firefox-extension.test.js tests/accessibility.test.js tests/extension-package.test.js tests/src-jsdoc-contract.test.js
   deno fmt --check src/llm/shader-prompt.js src/llm/shader-llm-client.js src/avatar-settings.js tests/shader-prompt.test.js tests/shader-llm-client.test.js tests/avatar-settings.test.js tests/custom-shader-panel.test.js tests/popup-controller.test.js tests/firefox-extension.test.js tests/accessibility.test.js tests/extension-package.test.js tests/src-jsdoc-contract.test.js
   ```
6. Report all modified test files and exact commands for Luke to run manually:
   ```bash
   ./test.sh --check tests/shader-prompt.test.js tests/shader-llm-client.test.js tests/avatar-settings.test.js tests/custom-shader-panel.test.js tests/popup-controller.test.js tests/firefox-extension.test.js tests/accessibility.test.js tests/extension-package.test.js tests/shader-contract.test.js tests/src-jsdoc-contract.test.js
   ```
   Full suite:
   ```bash
   ./test.sh --check
   ```
