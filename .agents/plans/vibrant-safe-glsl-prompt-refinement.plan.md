# Vibrant, Safe GLSL Prompt Refinement Plan

## Goal

Restore rich color vibrancy, saturation, luminous glow, and creative punch to two-stage custom GLSL shaders on `feature/refine-user-prompt` while strictly preventing dangerous temporal flashing (>3 Hz), harsh strobing, and sudden full-frame brightness spikes.

## Root Cause Analysis (Changes on `feature/refine-user-prompt`)

Comparing `feature/refine-user-prompt` against `release/1.0.0` (`f184e3f`) identified five concrete causes behind the muted, over-tempered shader outputs:

1. **Duplicated negative safety warnings in `SHADER_SYSTEM_PROMPT`**: `SHADER_SYSTEM_PROMPT` grew from `6,218` chars on `release/1.0.0` to `6,919` chars after `SHADER_PIPELINE_CONTEXT` was inlined at the top. That repeated `"forbid rapid bright flashing lights ... sudden full-frame luminance spikes, or clipped pure-white glare"`, crop-safe framing, and `"NEVER perform a complete screen takeover"` twice—including inside the highest-attention opening lines. LLMs hedge repeated negative luminance warnings by dimming saturation, glow, and contrast across the entire shader.
2. **Conflation of static color vibrancy with temporal flashing hazards**: Current wording warns against `"bright flashing lights"` and `"luminance spikes"` without clearly separating *unsafe rapid temporal oscillation (>3 Hz strobing or abrupt on-off luminance jumps)* from *safe, rich, saturated, steady or smoothly breathing vivid colors and luminous glows*.
3. **Overly clinical, low-temperature Stage 1 refinement (`temperature: 0.4`)**: Stage 1 (`PROMPT_REFINEMENT_SYSTEM_PROMPT` + `refineShaderPrompt`) runs at `temperature: 0.4` with dry technical phrasing (`"SDF geometry ... lighting/shading, color palette"`) and no positive direction to enrich color harmony, multi-hue gradients, glowing rims, or visual contrast—causing Stage 1 to rewrite vivid user prompts into conservative, washed-out engineering prose.
4. **Verbose Stage 1 brief overshadowing `<avatar_description>` in Stage 2**: Allowing Stage 1 to emit up to `1500` chars of dense specification directly before the final generation directive lets muted Stage 1 prose drown out the user's punchy `<avatar_description>` and dominate Stage 2's creative focus.
5. **Missing positive color and lighting direction in Stage 2 (`SHADER_SYSTEM_PROMPT` + `buildGenerationMessages`)**: Neither Stage 1 nor Stage 2 explicitly encourages vibrant multi-stop palettes (such as cosine palettes, complementary highlights, emissive Fresnel rims, and strong contrast against dark backgrounds) or clarifies that tone-mapping should preserve rich saturation rather than muddying or desaturating colors.

## Architectural Design

### Stage 1: Vivid, GLSL-Only Prompt Refinement (`src/llm/shader-prompt.js`)

- Keep Stage 1 focused strictly on GLSL ES 3.00 visual and procedural refinement (no WebRTC, camera, privacy-blur, or codec bloat).
- Explicitly instruct Stage 1 to **elevate color vibrancy and visual impact**:
  - Specify vivid, saturated multi-hue palettes (3–4 harmonious or contrasting colors, cosine color ramps, iridescent/neon accents, deep dark contrast backdrops).
  - Highlight luminous Fresnel rims, soft emissive glows, bold 2D/3D SDF or raymarched silhouettes, and expressive procedural motion.
- Include a **targeted temporal-only safety rule**:
  - Preserve energetic themes (neon, lightning, rave, plasma) using rich saturated colors and **smooth, continuous, low-frequency motion** (flowing color gradients, gentle breathing glows, travelling energy waves).
  - Forbid only rapid flashing (>3 Hz), harsh strobing, and abrupt full-frame brightness spikes.
- Target **punchy, concise briefs** (~400–800 chars, while keeping the hard sanitized cap at `MAX_REFINED_PROMPT_LENGTH = 1500` for backward compatibility) so `<refined_prompt>` amplifies rather than drowns out `<avatar_description>`.
- Preserve the strict plain-text, non-GLSL output contract (no GLSL code, no `#version 300 es`, no markdown code fences) and `<user_prompt>` prompt-injection isolation.

### Stage 1 Sampling Temperature (`src/llm/shader-llm-client.js`)

- Raise `refineShaderPrompt` sampling temperature from `0.4` to `0.65` (either via a clear constant or directly in the call) for richer, more vivid creative art direction in Stage 1.
- Keep Stage 2 GLSL generation at `0.35` so shader syntax remains deterministic and first-pass-compilable.

### Stage 2: Deduplicated, Vibrancy-Affirming Generation (`src/llm/shader-prompt.js`)

- **Deduplicate `SHADER_SYSTEM_PROMPT`**: remove the redundant opening bullets introduced when `SHADER_PIPELINE_CONTEXT` was inlined, trimming `SHADER_SYSTEM_PROMPT` back to a single-pass structure (`6,605` chars, strictly `< 6800` and well under the `7500` limit — adjusted from `< 6200` because the `release/1.0.0` baseline evaluated to `6,218` chars) while retaining every existing contract rule (WebRTC platforms, framing, multi-resolution/codec readability, all 3 camera states, audio uniforms, and GLSL ES 3.00 constraints).
- **Separate vibrancy from temporal flashing safety**: add concise positive color and lighting guidance:
  - Favor rich, saturated, vibrant multi-hue palettes—cosine ramps, luminous Fresnel rims, emissive glows, and deep contrast—while keeping animation smooth and continuous.
  - Never emit rapid >3 Hz flashing, harsh strobing, or abrupt full-frame luminance spikes; use smooth low-frequency breathing or flowing color waves instead.
  - Preserve color saturation when tone-mapping (ACES/Reinhard) and avoid muddy or washed-out gray palettes.
- **Clarify dual-prompt hierarchy in `buildGenerationMessages`**: frame `<avatar_description>` as the primary creative vision and `<refined_prompt>` as GLSL-specific visual, color, and technique direction so Stage 2 synthesizes vibrant, colorful shaders rather than conservatively averaging both blocks.

## Scope

### In Scope

- `src/llm/shader-prompt.js`: deduplicating `SHADER_SYSTEM_PROMPT`, separating temporal-flashing safety from static color vibrancy, updating `PROMPT_REFINEMENT_SYSTEM_PROMPT`, `buildRefinementMessages`, and `buildGenerationMessages` (plus an optional concise vibrancy reminder in `buildRepairMessages` if helpful).
- `src/llm/shader-llm-client.js`: raising Stage 1 `refineShaderPrompt` temperature from `0.4` to `0.65` (keeping Stage 2 at `0.35`).
- Re-syncing `extension/lib/llm/shader-prompt.js` and `extension/lib/llm/shader-llm-client.js` via `./build-extension.sh extension`.
- Updating deterministic unit tests in `tests/shader-prompt.test.js` and `tests/shader-llm-client.test.js`.

### Out of Scope

- Removing or bypassing the two-stage refinement architecture.
- Modifying `src/avatar-engine.js`, `src/shaders/avatar-shaders.js`, `src/shaders/custom-shader-validator.js`, `src/custom-shader-panel.js`, `src/extension/webext-api.js`, `extension/background.js`, or `index.html`.
- Changing `MAX_REFINED_PROMPT_LENGTH` (`1500`) or `MAX_CUSTOM_PROMPT_LENGTH` (`500`).
- Weakening camera visibility (`u_cameraOpacity`, no complete screen takeovers) or photosensitivity protection against rapid >3 Hz flashing/strobing.

## Ordered Implementation Steps

1. **Deduplicate and rebalance `SHADER_SYSTEM_PROMPT` in `src/llm/shader-prompt.js`**: remove the redundant top-level pipeline bullets introduced when `SHADER_PIPELINE_CONTEXT` was inlined, add positive vibrant-color/glow/saturation guidance, and frame photosensitivity strictly around rapid temporal flashing (>3 Hz), harsh strobing, and abrupt full-frame spikes.
2. **Update `PROMPT_REFINEMENT_SYSTEM_PROMPT`, `buildRefinementMessages`, and `buildGenerationMessages` in `src/llm/shader-prompt.js`**: instruct Stage 1 to amplify vivid multi-hue palettes, contrast, and smooth continuous motion while forbidding dangerous temporal flashes/strobing and targeting concise briefs (~400–800 chars, `1500` hard cap); clarify `<avatar_description>` as primary intent and `<refined_prompt>` as GLSL visual/color direction in Stage 2.
3. **Raise Stage 1 sampling temperature in `src/llm/shader-llm-client.js`**: change `refineShaderPrompt` temperature from `0.4` to `0.65` while keeping Stage 2 at `0.35`.
4. **Sync extension artifacts and run static checks**: run `./build-extension.sh extension`, verify `deno check src/llm/shader-prompt.js src/llm/shader-llm-client.js`, and confirm `extension/page-bridge.js` remains isolated from `src/llm/*`.
5. **Update unit tests**: adjust `tests/shader-prompt.test.js` and `tests/shader-llm-client.test.js` to cover the updated prompts, hierarchy, deduplication budget, and `0.65` / `0.35` temperatures. (Do not run tests automatically; Luke runs them manually.)

## Files & Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `src/llm/shader-prompt.js` | Edit | Deduplicate `SHADER_SYSTEM_PROMPT`, separate temporal flashing safety from color vibrancy, enrich Stage 1 prompt with vivid/concise GLSL direction, clarify dual-prompt hierarchy in `buildGenerationMessages` |
| `src/llm/shader-llm-client.js` | Edit | Raise Stage 1 `refineShaderPrompt` temperature from `0.4` to `0.65` (keep Stage 2 at `0.35`) |
| `extension/lib/llm/shader-prompt.js` | Rebuild | Synced copy produced by `./build-extension.sh extension` |
| `extension/lib/llm/shader-llm-client.js` | Rebuild | Synced copy produced by `./build-extension.sh extension` |
| `tests/shader-prompt.test.js` | Edit | Verify deduplicated budget (`< 6800`), vibrancy + temporal-only safety wording, concise Stage 1 prompt, and dual-prompt hierarchy |
| `tests/shader-llm-client.test.js` | Edit | Verify Stage 1 temperature `0.65` across providers and Stage 2 temperature `0.35` |

## Verification

### Automated Tests (run manually by Luke)

```bash
./test.sh --check tests/shader-prompt.test.js tests/shader-llm-client.test.js tests/extension-package.test.js tests/src-jsdoc-contract.test.js
```

Full suite:

```bash
./test.sh --check
```

### Manual Browser A/B Visual Checks

1. **Vibrant prompts** (`"neon cyberpunk fox"`, `"rainbow crystal prism"`, `"bioluminescent jellyfish"`): compare against pre-change branch output and confirm noticeably richer multi-hue saturation, luminous rim glows, and stronger contrast while preserving the user's subject.
2. **Hazard-prone prompts** (`"electric lightning storm"`, `"rave laser club"`, `"strobe disco ball"`): confirm intense saturated colors and flowing/breathing energy motion with zero rapid flashing (>3 Hz), harsh strobing, or abrupt full-frame brightness spikes.
3. **Camera ON + Privacy Blur OFF check**: verify the user stays clearly visible behind outer framing/auras/glows and `u_cameraOpacity == 0.0` reveals the unobstructed camera feed.
4. **First-pass GLSL compile check**: verify Stage 2 at `temperature: 0.35` continues producing valid, first-pass-compilable GLSL ES 3.00 shaders.
