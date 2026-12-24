# Refine Shader Prompts for Token Efficiency Plan

## Goal

Refine `src/llm/shader-prompt.js` to cut fixed input-token boilerplate across Stage 1 refinement, Stage 2 generation, and repair prompts by ~50–55% while preserving every WebGL2 GLSL ES 3.00, audio-reactivity, privacy-first camera, accessibility, and visual-craft requirement aligned with `PRODUCT_VISION.md`. Update `tests/shader-prompt.test.js` to assert behavioral contracts and tighter character budgets rather than brittle verbatim prose, and re-sync `extension/lib/llm/shader-prompt.js`.

## Baseline Measurement & Root Causes of Token Bloat

Exact measured baseline sizes from `src/llm/shader-prompt.js`:

| Prompt piece | Baseline chars | Est. tokens (~4 ch/tok) | Planned cap |
| --- | ---: | ---: | ---: |
| `PROMPT_REFINEMENT_SYSTEM_PROMPT` | 2,403 | ~600 | `< 1,250` |
| `buildRefinementMessages()` user wrapper overhead | 485 | ~120 | `< 180` |
| `SHADER_SYSTEM_PROMPT` | 6,695 | ~1,675 | `< 4,000` |
| `buildGenerationMessages()` user wrapper overhead | 1,193 | ~300 | `< 280` |
| `buildRepairMessages()` user wrapper overhead | 774 | ~195 | `< 350` |
| **Stage 1 + Stage 2 fixed boilerplate total** | **10,776** | **~2,700** | **`< 5,600`** |

In addition to the fixed boilerplate above, up to `MAX_REFINED_PROMPT_LENGTH = 1500` chars are currently carried from Stage 1 into Stage 2 and every repair retry.

### Root Causes

1. **System ↔ user message duplication**: `buildRefinementMessages()`, `buildGenerationMessages()`, and `buildRepairMessages()` repeat paragraphs already enforced in their respective system prompts (~1,400 chars wasted in Stage 1+2, ~550 chars per repair).
2. **Dead / contradictory "examples" prose**: `SHADER_SYSTEM_PROMPT` (~270 chars) and `buildGenerationMessages()` (~100 chars) warn not to copy provided GLSL code snippets/examples even though no code snippets exist in the prompt. `PROMPT_REFINEMENT_SYSTEM_PROMPT` embeds all 4 `STARTER_AVATAR_PROMPTS` (~450 chars) plus a ~180-char "do not copy/blend" disclaimer—even though those starter chips are ~100-char user inputs rather than 400–800 char refined briefs.
3. **Intra-prompt repetition & host-internal trivia in `SHADER_SYSTEM_PROMPT`**: Clean negative space (`layerAlpha = 0.0`), single foreground layer over `u_cameraTex`/dark void, no double-gamma on sRGB `u_cameraTex`, animal/mammal head non-revolving orientation, `gl_VertexID` / zero `in` varyings, and opaque `fragColor` are each repeated 2–3 times across Sections 1, 3, and 4. Listing all 7 WebRTC platform names and host internals (`webglcontextlost -> Voice Orb`, `context alpha: false`, `disables the host Camera Layer compositor`) adds tokens without improving GLSL output.
4. **Oversized Stage 1 refined-brief budget**: Targeting `~400-800 chars` with `MAX_REFINED_PROMPT_LENGTH = 1500` inflates both Stage 1 output tokens and Stage 2 / repair input tokens.

## Scope

### In Scope

- **`src/llm/shader-prompt.js`**:
  - Lower `MAX_REFINED_PROMPT_LENGTH` from `1500` to `800` (Stage 1 target `~250-450 chars`, max `800`).
  - Keep `STARTER_AVATAR_PROMPTS` export unchanged (still used as UI starter chips / exported API), but stop embedding `STARTER_AVATAR_PROMPTS` and its copy-warning prose into `PROMPT_REFINEMENT_SYSTEM_PROMPT`.
  - Condense `PROMPT_REFINEMENT_SYSTEM_PROMPT` from 2,403 chars to `< 1,250` chars (~50% reduction) while keeping:
    - Single crisp foreground layer over clean transparent negative space, zero noisy background clutter.
    - Multi-part compound 2D/3D SDF craft with vivid multi-hue palettes, Fresnel rims, and cosine ramps.
    - Animal/mammal head-only front-facing non-revolving mask rule.
    - Animal/mammal 2D/3D SDF mic-driven talking mouth + reactive parts rule.
    - Smooth `<= 3 Hz` temporal safety (no rapid flashing, strobing, or abrupt luminance spikes).
    - Plain-text-only output (no GLSL, no `#version 300 es`, no markdown code fences).
    - `<user_prompt>` prompt-injection boundary.
    - Exclusion of all Stage 2-only terms (`WebRTC`, `Privacy Blur`, `u_cameraOpacity`, `VP8/VP9/H.264`, `Reduced Motion`, `complete screen takeover`).
  - Condense `SHADER_SYSTEM_PROMPT` from 6,695 chars to `< 4,000` chars (~40–45% reduction; avoid unnecessary markdown backticks around short tokens to save BPE tokens) while stating every `PRODUCT_VISION.md` requirement cleanly once:
    - **Section 1 (Visuals, Framing, Motion & Color)**: Aspect-corrected `uv`, single foreground layer `(layerCol, layerAlpha)` over `u_cameraTex` or dark void (`layerAlpha = 0.0` in clean negative space, zero full-frame fbm/fog/grain/busy backdrop, no duplicate/unrelated object layers), multi-part compound 2D/3D SDF craft (`1.5 / max(u_resolution.y, 1.0)` AA in 2D; `0.001` hit threshold, tetrahedral normals, key/fill/specular/Fresnel in 3D), crop-safe UV radius `0.28..0.42` (16:9/4:3/1:1/circular, 360p/480p/720p, bold silhouettes, no `<2px` hairlines/moiré/VP8/VP9/H.264-hostile static), vivid saturated multi-hue palettes (cosine ramps, Fresnel rims, emissive glows, ACES/Reinhard saturation-preserving tone-mapping, gamma `pow(clamp(shaderCol, 0.0, 1.0), vec3(1.0 / 2.2))` only on `shaderCol`), temporal safety (no `>3 Hz` flashing, strobing, or abrupt luminance spikes), orbit/timing (`yaw=0.0, pitch=0.12, distance=3.6`, pitch `-1.25..1.25`, distance `2.0..12.0`, `u_angles.x` auto-drift / `sin(u_angles.x)` parallax EXCEPT animal/mammal head masks stay front-facing ignoring `u_angles.x` yaw, `mod(u_time, 628.3185)`, stateless `u_time == 0.0` Pause frame, Reduced Motion `0.22x` time with unscaled audio).
    - **Section 2 (Microphone & Voice Inputs)**: `float audioOn = u_audioActive * u_audioReact;` (`0/1`, `0..2`), zero-state (`u_audioActive < 0.5`: `u_audio == vec4(0.0)`, FFT `0.0`, waveform `0.5`), `u_audio` bands (`.x` 20-160 Hz bass, `.y` 160-1400 Hz mid/voice, `.z` 1400-8000 Hz high, `.w` rms), `u_beatPulse`, `u_audioTex` (`512x2 R8`, `u` in `[0.01, 0.99]`, `y=0.25` FFT speech `u=0.02..0.38`, `y=0.75` waveform `(r - 0.5) * 2.0`), clamped vocal envelope safe to `u_audioReact == 2.0`, 3 presence states (Audio OFF full-brightness idle, Live Mic Silent standby glow, Speaking clamped response), animal/mammal 2D/3D SDF mouth talking + reactive parts.
    - **Section 3 (Privacy-First Camera Compositing)**: Always declare & use `u_cameraTex`, `u_cameraActive`, `u_cameraBlur`, `u_cameraOpacity`; `screenUv = gl_FragCoord.xy / max(u_resolution, vec2(1.0))`; `cam = texture(u_cameraTex, screenUv).rgb`; `op = clamp(u_cameraOpacity, 0.0, 1.0)`; `u_cameraTex` is upright, aspect-cropped, already sRGB (never double-gamma), pre-mirrored (do NOT flip `screenUv.x`), black when OFF, hardware-blurred when `u_cameraBlur > 0.5` (never sharpen/unblur); never completely cover user when `u_cameraActive > 0.5` (`op == 0.0` MUST reveal unobstructed `cam`; composite via `mix(cam, shaderCol, op * layerAlpha)` or additive glow); smooth live toggles across all 3 states (Camera OFF, Camera ON + Privacy Blur ON, Camera ON + Privacy Blur OFF keeping face/center visible).
    - **Section 4 (Strict GLSL ES 3.00 Contract & GPU Safety)**: `#version 300 es`, `precision highp float;`, `out vec4 fragColor;`, `void main()`, stateless fullscreen triangle (`gl_VertexID`, zero `in` varyings), opaque `fragColor = vec4(finalCol, 1.0);`, exact typed `CUSTOM_SHADER_UNIFORMS` allowlist, `MAX_CUSTOM_GLSL_BYTES` (24576) cap, balanced delimiters, no unclosed `/*`, explicit floats (`0.0`, `float(i)`), FORBIDDEN list (`texture2D`, `gl_FragColor`, `varying`, `attribute`, `discard`, `while`, `do-while`, `for(;;)`, `#extension`, recursion), constant int loop bounds `<= 96` (prefer 48-72 + early exit), math guards (`max(..., 1e-4)`, `clamp(..., -1.0, 1.0)` for `asin`/`acos`, `pow(max(x, 1e-4), y)`, no `normalize(vec3(0.0))`), `<avatar_description>` & `<refined_prompt>` prompt-injection boundary.
  - Slim `buildRefinementMessages()` user wrapper overhead from 485 chars to `< 180` chars (concise directive + `<user_prompt>` tags).
  - Slim `buildGenerationMessages()` user wrapper overhead from 1,193 chars to `< 280` chars (primary/refined hierarchy + XML tags + `#version 300 es` output reminder; remove duplicated system rules).
  - Slim `buildRepairMessages()` user wrapper overhead from 774 chars to `< 350` chars (attempt number + concise repair preservation directive + XML tags + `#version 300 es` output reminder; keep `<refined_prompt>` forwarding so `tests/shader-llm-client.test.js` and repair visual fidelity remain intact).
  - Preserve all 9 public exports and 3 JSDoc typedefs required by `tests/src-jsdoc-contract.test.js` (`StarterAvatarPrompt`, `ShaderPromptMessages`, `RepairMessageParams`, `STARTER_AVATAR_PROMPTS`, `MAX_REFINED_PROMPT_LENGTH`, `PROMPT_REFINEMENT_SYSTEM_PROMPT`, `SHADER_SYSTEM_PROMPT`, `sanitizePromptDescription`, `sanitizeRefinedPrompt`, `buildRefinementMessages`, `buildGenerationMessages`, `buildRepairMessages`).
- **`tests/shader-prompt.test.js`**:
  - Replace brittle verbatim-prose regex checks (7 call platform brand names, dead `"guidance only"` / `"two layers of objects"` / starter-example-in-refinement checks, repeated user-wrapper sentences, and old `1500` cap) with clean behavioral/contract tests plus strict new token/length budgets (`PROMPT_REFINEMENT_SYSTEM_PROMPT.length < 1250`, `SHADER_SYSTEM_PROMPT.length < 4000`, user-wrapper overhead caps, and Stage 1+2 combined boilerplate `< 5600` chars).
  - Keep all sanitization, delimiter-injection hardening, UTF-8 byte truncation, GLSL rejection in `sanitizeRefinedPrompt`, attempt normalization, uniform allowlist, forbidden tokens, privacy/camera 3-state, audio semantics, temporal safety, and animal/mammal head mask/mouth-talking assertions.
- **`extension/lib/llm/shader-prompt.js`**:
  - Re-synced via `./build-extension.sh extension`.

### Out of Scope

- Changes to `src/llm/shader-llm-client.js` (e.g., skipping Stage 1 refinement conditionally or adding provider-specific prompt-caching headers — can be a separate follow-up).
- Removing `<refined_prompt>` forwarding from `buildRepairMessages()` (kept to preserve `tests/shader-llm-client.test.js` and visual consistency on repairs).
- Changes to `src/shaders/custom-shader-validator.js`, `src/avatar-engine.js`, or `STARTER_AVATAR_PROMPTS` chip content.
- Weakening any privacy, camera blur, WebGL2 contract, GPU TDR safety, or WCAG temporal safety invariant in `PRODUCT_VISION.md`.

## Edge Cases & Pitfalls

1. **JSDoc contract test (`tests/src-jsdoc-contract.test.js`)**: All 9 exports and 3 typedefs must remain unchanged with valid JSDoc comments (and no file header comment).
2. **Cross-suite compatibility (`tests/shader-llm-client.test.js`)**: Uses `PROMPT_REFINEMENT_SYSTEM_PROMPT`, `SHADER_SYSTEM_PROMPT`, and checks `<refined_prompt>` forwarding in both generation and repair requests (with short briefs well under 800 chars).
3. **Extension sync & isolation (`tests/extension-package.test.js`)**: `extension/lib/llm/shader-prompt.js` must match `src/llm/shader-prompt.js` byte-for-byte, and `extension/page-bridge.js` must never bundle `SHADER_SYSTEM_PROMPT` or `PROMPT_REFINEMENT_SYSTEM_PROMPT`.
4. **No silent requirement loss**: Compressing prose must not drop critical numeric/GLSL contracts (`0.25`/`0.75` audio texture rows, `20-160`/`160-1400`/`1400-8000` Hz, `0.28..0.42` framing, `<= 96` loops, `>3 Hz` safety, `0.22x` Reduced Motion, `u_time == 0.0`, `do NOT flip screenUv.x`, `discard` forbidden, `u_cameraOpacity == 0.0` unobstructed camera, animal/mammal head non-revolving + talking mouth).
5. **Stage 1 / Stage 2 boundary**: `PROMPT_REFINEMENT_SYSTEM_PROMPT` and `buildRefinementMessages()` must continue excluding Stage 2 implementation terms (`WebRTC`, `Privacy Blur`, `u_cameraOpacity`, `VP8/VP9/H.264`, `Reduced Motion`, `complete screen takeover`).
6. **Sanitization & injection hardening**: `sanitizePromptDescription`, `sanitizeRefinedPrompt` (now capping at `800`), and `truncateUtf8Bytes` in `buildRepairMessages` must continue stripping all 5 prompt tags case-insensitively and handling `null`/non-string/oversized inputs safely.

## Ordered Steps

1. Update `tests/shader-prompt.test.js` (per TDD plan) to encode the tightened length/overhead budgets, updated `MAX_REFINED_PROMPT_LENGTH = 800`, and behavioral contract assertions aligned with `PRODUCT_VISION.md`.
2. Refine `MAX_REFINED_PROMPT_LENGTH`, `PROMPT_REFINEMENT_SYSTEM_PROMPT`, `SHADER_SYSTEM_PROMPT`, `buildRefinementMessages`, `buildGenerationMessages`, and `buildRepairMessages` in `src/llm/shader-prompt.js` while keeping all exports, typedefs, and sanitizers intact.
3. Re-sync `extension/lib/llm/shader-prompt.js` via `./build-extension.sh extension`.
4. Run static checks (`deno check`, `deno lint`, `deno fmt --check`) and inspect character/token measurements.
5. Report modified test files and verification commands for Luke to run manually (per Coding Harness: do not run unit tests automatically).

## Files / Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `src/llm/shader-prompt.js` | Edit | Tighten `MAX_REFINED_PROMPT_LENGTH` to `800` and condense Stage 1, Stage 2, generation, and repair prompts while preserving every contract requirement |
| `extension/lib/llm/shader-prompt.js` | Rebuild | Synced extension copy generated by `./build-extension.sh extension` |
| `tests/shader-prompt.test.js` | Edit | Replace brittle verbatim-prose assertions with behavioral contracts and enforce tightened character/overhead budgets |

## Verification

### Static Checks (during implementation)

```bash
./build-extension.sh extension
deno check src/llm/shader-prompt.js
deno lint src/llm/shader-prompt.js tests/shader-prompt.test.js
deno fmt --check src/llm/shader-prompt.js tests/shader-prompt.test.js
```

### Unit Tests (run manually by Luke)

```bash
./test.sh --check tests/shader-prompt.test.js tests/shader-llm-client.test.js tests/extension-package.test.js tests/src-jsdoc-contract.test.js
```

Full suite:

```bash
./test.sh --check
```

### Manual Visual / LLM Quality Checks

1. Non-animal custom prompt (e.g., `"glowing origami crane"`): verify single crisp foreground layer, clean negative space, smooth motion, and valid WebGL2 compilation.
2. Animal/mammal head mask prompt (e.g., `"cyberpunk fox head mask"`): verify front-facing non-revolving orientation and mic-driven mouth talking.
3. Camera states: verify Camera OFF, Camera ON + Privacy Blur ON, and Camera ON + Privacy Blur OFF across `u_cameraOpacity` `0%`–`100%` (with `0%` revealing unobstructed camera feed).
4. Pause (`u_time == 0.0`) & Reduced Motion: verify stateless frame at Pause and gentler motion under Reduced Motion.
5. Token usage: verify provider input-token usage drops by ~50%+ in network/provider dashboard logs.
