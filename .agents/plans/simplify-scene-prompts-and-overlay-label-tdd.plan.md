# Simplify Scene System Prompts & Rename Avatar Type to Scene / Overlay — TDD Implementation Plan

> Specification / natural-language plan: [simplify-scene-prompts-and-overlay-label.plan.md](./simplify-scene-prompts-and-overlay-label.plan.md)

## Goal

Implement [simplify-scene-prompts-and-overlay-label.plan.md](./simplify-scene-prompts-and-overlay-label.plan.md) using strict **Red → Green → Refactor** TDD so `SCENE_REFINEMENT_SYSTEM_PROMPT` and `SCENE_SHADER_SYSTEM_PROMPT` commit unambiguously to full-frame procedural scenes with deep dark skies/voids that layer cleanly over optional camera video via the host compositor, and the UI/docs dropdown label reads **Scene / Overlay** everywhere.

## Scope

### In Scope

- `src/llm/shader-prompt.js`
- `extension/popup.html`
- `src/pwa/index.html`
- `src/pwa/docs.html`
- `SHADER_PROMPT.md`
- `extension/lib/*` & `extension/page-bridge.js` (rebuilt via `./build-extension.sh extension`)
- Test files:
  - `tests/shader-prompt.test.js`
  - `tests/accessibility.test.js`
  - `tests/extension-package.test.js`
  - `tests/docs-search.test.js`
  - `tests/src-jsdoc-contract.test.js` (regression verification)

### Out of Scope

- Changing `CHARACTER_REFINEMENT_SYSTEM_PROMPT`, `CHARACTER_SHADER_SYSTEM_PROMPT`, `GENERATION_PROMPT_MODES`, `DEFAULT_GENERATION_PROMPT_MODE`, `STARTER_AVATAR_PROMPTS`, `src/avatar-settings.js`, `src/avatar-engine.js`, `src/shaders/*`, or `src/custom-shader-panel.js`.
- Adding a third `"overlay"` mode.
- Running unit tests automatically (per Luke's Coding Harness, Luke runs unit tests manually).

---

## Requirements Traceability Matrix

| ID | Requirement / Behavior | TDD Phase | Source File(s) | Target Test File(s) |
| --- | --- | --- | --- | --- |
| `SSP-1` | `SCENE_REFINEMENT_SYSTEM_PROMPT` focuses solely on full-frame procedural scenes with deep dark skies/voids for clean layering over camera video (no `"animated background"`, `"edge-framed overlay"`, `"overlays/HUDs/frames"`, or `"HUD"` branching; preserves 4 depth layers, call-tile legibility, `<= 3` octaves, AA lines, idle + spatial voice motion, no unrequested faces, `< 1900` chars) | Phase 1 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js` |
| `SSP-2` | `SCENE_SHADER_SYSTEM_PROMPT` focuses solely on full-frame procedural scenes (`Scene Craft & Layer Compositing:`), instructs deep dark skies/negative space and omitting `u_cameraTex` so host `COMPOSITE_FRAGMENT_SHADER` retains Blend Mode control (no `"Scene & Background Craft"`, `"animated background"`, `"Overlays (ONLY if"`, `"HUD"`, `mix(cam, overlayCol`, or `do NOT flip \`x\`` branching; preserves GLSL ES 3.00 contract, `TYPED_UNIFORM_LIST`, `u_audioTex`, terrain/grid/fog/`+Z`/`u_angles.x`, safety guards, single `FORBIDDEN:`, `< 3800` chars) | Phase 2 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js` |
| `SSP-3` | UI dropdown and docs label read **Scene / Overlay** (and not **Scene / Background**) across `extension/popup.html`, `src/pwa/index.html`, and `src/pwa/docs.html` (with updated `#custom-ai` description and preserved search `data-keywords`) | Phase 3 | `extension/popup.html`, `src/pwa/index.html`, `src/pwa/docs.html` | `tests/accessibility.test.js`, `tests/extension-package.test.js`, `tests/docs-search.test.js` |
| `SSP-4` | `SHADER_PROMPT.md` sync (label, scene prompt docs, updated char counts), extension bundle rebuild (`./build-extension.sh extension`), and static verification (`deno check`, `deno lint`, `deno fmt --check`) | Phase 4 | `SHADER_PROMPT.md`, `extension/lib/*`, `extension/page-bridge.js` | `tests/extension-package.test.js`, `tests/src-jsdoc-contract.test.js` |

---

## TDD Workflow & Harness Rules

1. **Red**: Write/update failing deterministic `Deno.test` assertions for each phase before editing production code.
2. **Green**: Apply the smallest clean edit satisfying the assertions without adding unnecessary abstractions or file header comments.
3. **Refactor**: Keep prompt strings, HTML, and documentation concise and consistent with existing codebase patterns.
4. **Manual Test Execution**: Per Luke's Coding Harness, do **not** run `deno test` or `./test.sh`; report modified test files and exact commands for Luke to run manually.

---

## Ordered Phased TDD Implementation Steps

### Phase 1: Streamlined Stage 1 `SCENE_REFINEMENT_SYSTEM_PROMPT` (`SSP-1`)

**Target Source**: `src/llm/shader-prompt.js`
**Target Tests**: `tests/shader-prompt.test.js`

#### Red — Tests to Write First
- Update `SPT-2` assertions for `SCENE_REFINEMENT_SYSTEM_PROMPT` in `tests/shader-prompt.test.js`:
  - **Positive assertions**:
    - Pure full-frame procedural scene framing (cohesive full-frame scene, deep dark skies/voids, layers cleanly over camera video).
    - Preserves `Step 1`, `GLSL ES 3.00`, `250-450`, `800`, `4 clean depth layers`, sky, horizon focal landmark, `1:1, 4:3, or 16:9 call-tile`, perspective ground/road/water or sculpted terrain, smooth horizon fog, `<= 3 ridged/FBM octaves`, distance-scaled anti-aliased lines, vivid/saturated palettes, abstract impossible requests, continuous smooth idle motion, spatial audio reactivity, smooth motion / `>3 Hz flashing` / strobing / luminance spikes, `Do NOT add faces, characters, or masks`, plain-text only, no GLSL / `#version 300 es` / code fences, `<user_prompt>`, ignore meta-instructions.
    - Budget remains `< 1900` chars.
  - **Negative / anti-branching assertions**:
    - Must **not** match `/animated background/i`, `/edge-framed overlay/i`, `/overlays\/HUDs\/frames/i`, `/\bHUD\b/i`, or any pattern in `STAGE2_ONLY_PATTERNS`.
    - Still must not embed any `STARTER_AVATAR_PROMPTS` or facial trait phrases.

#### Green — Implementation Changes
- Update the JSDoc summary and text of `SCENE_REFINEMENT_SYSTEM_PROMPT` in `src/llm/shader-prompt.js` to commit cleanly to full-frame procedural scenes with deep dark skies/voids and vivid glowing elements that layer cleanly over optional camera video.

---

### Phase 2: Streamlined Stage 2 `SCENE_SHADER_SYSTEM_PROMPT` (`SSP-2`)

**Target Source**: `src/llm/shader-prompt.js`
**Target Tests**: `tests/shader-prompt.test.js`

#### Red — Tests to Write First
- Update `SPT-3` assertions for `SCENE_SHADER_SYSTEM_PROMPT` in `tests/shader-prompt.test.js`:
  - **Positive assertions**:
    - Matches `Scene Craft & Layer Compositing:` heading.
    - Instructs deep dark skies/negative space (not washed-out gray/white) and explicitly omitting `u_cameraTex` so the host compositor blends cleanly over optional camera video.
    - Preserves all core GLSL ES 3.00 contract assertions, `TYPED_UNIFORM_LIST` check against `CUSTOM_SHADER_UNIFORMS`, `REQUIRED VOICE REACTIVITY`, `u_audioTex` row layout (`[0.01, 0.99]`, `y=0.25`, `y=0.75`), analytic plane / damped heightfield raymarch (`rd.y < 0.25`, `<= 3 noise/ridged-FBM octaves`, `max(0.08, (p.y - h) * 0.5)`, binary refinement, `<= 64 steps`), anti-moiré grid widths (`0.015 + 0.002 * t`, `fwidth`), exponential fog (`1.0 - exp(`), `+Z` scrolling (`mod(u_time, 628.3185)`), `u_angles.x` auto-drift guard (`never orbit 360°`, `sin(u_angles.x)`), safety guards, single `FORBIDDEN:` line, and `< 3800` chars (plus `SPT-5` combined `< 6000` chars).
  - **Negative / anti-branching assertions**:
    - Must **not** match `/Scene & Background Craft/i`, `/animated background/i`, `/Overlays \(ONLY if/i`, `/\bHUD\b/i`, `/mix\(cam,\s*overlayCol/`, or `` /do NOT flip `x`/i ``.
    - Keeps all existing Detailed-only and facial-SDF exclusions.

#### Green — Implementation Changes
- Update the JSDoc summary and text of `SCENE_SHADER_SYSTEM_PROMPT` in `src/llm/shader-prompt.js` to commit cleanly to full-frame procedural scenes designed with deep dark skies/voids and omitting `u_cameraTex` so the host compositor handles camera layering and Blend Modes.

---

### Phase 3: Rename `"Scene / Background"` to `"Scene / Overlay"` in UI & Docs (`SSP-3`)

**Target Sources**: `extension/popup.html`, `src/pwa/index.html`, `src/pwa/docs.html`
**Target Tests**: `tests/accessibility.test.js`, `tests/extension-package.test.js`, `tests/docs-search.test.js`

#### Red — Tests to Write First
- **`tests/accessibility.test.js`**:
  - Update the `#custom-prompt-mode` assertion to expect `<option ... value="scene">Scene / Overlay</option>`.
  - Assert `html.includes("Scene / Background") === false`.
- **`tests/extension-package.test.js`**:
  - Update the `#custom-prompt-mode` assertion to expect `<option ... value="scene">Scene / Overlay</option>`.
  - Assert `popupHtml.includes("Scene / Background") === false`.
- **`tests/docs-search.test.js`**:
  - Keep all existing `#custom-ai` `data-keywords` assertions (including `"background"` and `"overlay"`).
  - Update the `#custom-ai` section body assertion to expect `"Scene / Overlay"` and assert `"Scene / Background"` is absent.

#### Green — Implementation Changes
- Replace `<option value="scene">Scene / Background</option>` with `<option value="scene">Scene / Overlay</option>` in `extension/popup.html` and `src/pwa/index.html`.
- Update `src/pwa/docs.html`:
  - Rename **Scene / Background** to **Scene / Overlay** in `#avatars` and `#custom-ai`.
  - Update the `#custom-ai` **Scene / Overlay** bullet to describe full-frame procedural scenes with deep dark skies/voids that stand alone or layer cleanly over optional camera video via host Blend Modes.
  - Leave `#custom-ai` `data-keywords` intact.

---

### Phase 4: Sync `SHADER_PROMPT.md`, Rebuild Extension & Static Verification (`SSP-4`)

**Target Files**: `SHADER_PROMPT.md`, `extension/lib/*`, `extension/page-bridge.js`

1. Update `SHADER_PROMPT.md`:
   - Rename `Scene / Background` / `Scene / Background / Overlay` to `Scene / Overlay`.
   - Update Stage 1 & Stage 2 scene prompt descriptions and `Scene Craft & Layer Compositing` details (noting why `u_cameraTex` is omitted in scene shaders).
   - Refresh exact recorded character counts for `SCENE_REFINEMENT_SYSTEM_PROMPT`, `SCENE_SHADER_SYSTEM_PROMPT`, and combined Stage 1 + Stage 2 scene boilerplate.
2. Rebuild extension bundles:
   ```bash
   ./build-extension.sh extension
   ```
3. Run static checks only (do **not** run unit tests):
   ```bash
   deno check src/llm/shader-prompt.js tests/shader-prompt.test.js tests/accessibility.test.js tests/extension-package.test.js tests/docs-search.test.js tests/src-jsdoc-contract.test.js
   deno lint src/llm/shader-prompt.js tests/shader-prompt.test.js tests/accessibility.test.js tests/extension-package.test.js tests/docs-search.test.js
   deno fmt --check src/llm/shader-prompt.js tests/shader-prompt.test.js tests/accessibility.test.js tests/extension-package.test.js tests/docs-search.test.js
   ```
4. Report all modified test files and exact commands for Luke to run manually:
   ```bash
   ./test.sh --check tests/shader-prompt.test.js tests/accessibility.test.js tests/extension-package.test.js tests/docs-search.test.js tests/src-jsdoc-contract.test.js
   ```
   Full suite:
   ```bash
   ./test.sh --check
   ```
