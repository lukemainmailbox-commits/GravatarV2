# Refine Shader Prompts for Token Efficiency — TDD Implementation Plan

> Specification / natural language plan: [refine-shader-prompts-token-efficiency.plan.md](./refine-shader-prompts-token-efficiency.plan.md)

## Goal

Implement [refine-shader-prompts-token-efficiency.plan.md](./refine-shader-prompts-token-efficiency.plan.md) using strict **Red -> Green -> Refactor** TDD so `src/llm/shader-prompt.js` achieves ~50–55% boilerplate token reduction while preserving every `PRODUCT_VISION.md` WebGL2, audio, privacy/camera, accessibility, and prompt-safety contract.

## Scope

### In Scope

- `src/llm/shader-prompt.js`:
  - `MAX_REFINED_PROMPT_LENGTH` (`1500` -> `800`)
  - `PROMPT_REFINEMENT_SYSTEM_PROMPT` (`< 1250` chars)
  - `SHADER_SYSTEM_PROMPT` (`< 4000` chars)
  - `buildRefinementMessages` (`< 180` chars user wrapper overhead)
  - `buildGenerationMessages` (`< 280` chars user wrapper overhead)
  - `buildRepairMessages` (`< 350` chars user wrapper overhead)
- `extension/lib/llm/shader-prompt.js` (rebuilt via `./build-extension.sh extension`).
- `tests/shader-prompt.test.js` (behavioral contract tests, edge cases, and tightened length/overhead budgets).

### Out of Scope

- Changes to `src/llm/shader-llm-client.js`, `src/shaders/custom-shader-validator.js`, `src/avatar-engine.js`, or `STARTER_AVATAR_PROMPTS` chip content.
- Removing `<refined_prompt>` forwarding from `buildRepairMessages()`.
- Weakening any privacy, camera blur, WebGL2 contract, GPU TDR safety, or WCAG temporal safety invariant in `PRODUCT_VISION.md`.
- Running unit tests automatically (Luke runs tests manually per Coding Harness).

---

## Requirements Traceability Matrix

| ID | Requirement / Behavior | TDD Phase | Source File(s) | Target Test File(s) |
| --- | --- | --- | --- | --- |
| `SPT-1` | Tighten `MAX_REFINED_PROMPT_LENGTH` to `800` and preserve all `sanitizeRefinedPrompt` happy/sad behaviors (capping at 800, CRLF/blank-line normalization, plain-fence unwrapping, tag stripping, GLSL rejection, null/non-string/whitespace handling) | Phase 1 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js` |
| `SPT-2` | Condense `PROMPT_REFINEMENT_SYSTEM_PROMPT` (`< 1250` chars) and `buildRefinementMessages()` user wrapper (`< 180` chars overhead) — drop embedded `STARTER_AVATAR_PROMPTS` and duplicated user prose while preserving all visual craft, SDF, animal/mammal mask & talking mouth, temporal safety (`>3 Hz`), plain-text-only, `<user_prompt>` tag-injection, and Stage 2 exclusion invariants | Phase 1 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js` |
| `SPT-3` | Condense `SHADER_SYSTEM_PROMPT` (`< 4000` chars) — remove dead guidance-only/platform-list/host-trivia prose and cross-section duplication while preserving every GLSL ES 3.00 contract token, typed `CUSTOM_SHADER_UNIFORMS` allowlist, forbidden list (including `discard`), loop/math safety, audio Hz/texture/envelope/presence contract, privacy-first 3-state camera contract (`u_cameraOpacity == 0.0` unobstructed, sRGB, pre-mirrored, hardware blur), call-safe framing (`0.28..0.42`, 360p–720p, `VP8/VP9/H.264`), temporal safety (`>3 Hz`, Pause `u_time == 0.0`, Reduced Motion `0.22x`), and animal/mammal head mask + talking mouth rules, with single-occurrence deduplication checks | Phase 2 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js` |
| `SPT-4` | Condense `buildGenerationMessages()` (`< 280` chars overhead) and `buildRepairMessages()` (`< 350` chars overhead) — eliminate system-prompt repetition while preserving `<avatar_description>`, optional `<refined_prompt>`, `<compiler_error>`, `<broken_glsl>`, `#version 300 es` output directive, tag-injection hardening, UTF-8 byte cap, `attempt` normalization, and null/empty fallbacks | Phase 3 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js` |
| `SPT-5` | Combined Stage 1 + Stage 2 fixed boilerplate budget (`< 5600` chars) and preservation of `STARTER_AVATAR_PROMPTS` export (4 entries intact for UI chips) | Phase 3 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js` |
| `SPT-6` | Extension sync (`extension/lib/llm/shader-prompt.js`), static checks (`deno check`, `deno lint`, `deno fmt --check`), and JSDoc/package contract preservation | Phase 4 | `extension/lib/llm/shader-prompt.js` | `tests/extension-package.test.js`, `tests/src-jsdoc-contract.test.js` |

---

## TDD Workflow & Harness Rules

1. **Red**: Write failing deterministic `Deno.test` assertions in `tests/shader-prompt.test.js` for each phase before editing `src/llm/shader-prompt.js`.
2. **Green**: Apply the smallest clean edit in `src/llm/shader-prompt.js` that satisfies the new tests without losing any `PRODUCT_VISION.md` contract requirement.
3. **Refactor**: Keep prompt copy tight, avoid unnecessary markdown backticks around short tokens, eliminate cross-section repetition, avoid file header comments, and keep code/comments succinct.
4. **Manual Test Execution**: Per Luke's Coding Harness, do **not** run `deno test` or `./test.sh`; report all modified test files and exact commands for Luke to run manually.

---

## Ordered Phased TDD Implementation Steps

### Phase 1: Stage 1 Cap, Refinement System Prompt & User Wrapper (`SPT-1`, `SPT-2`)

**Target Source**: `src/llm/shader-prompt.js` (`MAX_REFINED_PROMPT_LENGTH`, `PROMPT_REFINEMENT_SYSTEM_PROMPT`, `buildRefinementMessages`)
**Target Tests**: `tests/shader-prompt.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `MAX_REFINED_PROMPT_LENGTH === 800`.
  - Assert `sanitizeRefinedPrompt` keeps briefs between `MAX_CUSTOM_PROMPT_LENGTH` and `800` intact, normalizes CRLF / excessive blank lines, unwraps plain code fences, and strips all 5 prompt tags case-insensitively.
  - Assert `PROMPT_REFINEMENT_SYSTEM_PROMPT` enforces: single crisp foreground layer, clean transparent negative space, zero noisy background clutter, multi-part compound 2D/3D SDF craft, vivid saturated multi-hue palettes / cosine ramps / Fresnel rims, animal/mammal head-only front-facing non-revolving mask rule, animal/mammal 2D/3D SDF mic-driven talking mouth + reactive parts rule, smooth motion without `>3 Hz` flashing/strobing/luminance spikes, plain-text-only output (no GLSL, no `#version 300 es`, no code fences), and `<user_prompt>` prompt-injection boundary.
  - Assert `buildRefinementMessages("Neon owl mask")` returns `system === PROMPT_REFINEMENT_SYSTEM_PROMPT`, wraps the description in `<user_prompt>...</user_prompt>`, and has user-wrapper overhead `< 180` chars (`msg.user.length - desc.length < 180`).
- **Sad / boundary / regression paths**:
  - Assert `sanitizeRefinedPrompt` caps strings over `800` chars to `800`, rejects GLSL fences / `#version 300 es` / `void main() { fragColor ... }`, and returns `""` for `null`, `undefined`, numbers, whitespace, and empty tags.
  - Assert `PROMPT_REFINEMENT_SYSTEM_PROMPT.length < 1250`.
  - Assert `PROMPT_REFINEMENT_SYSTEM_PROMPT` no longer embeds `STARTER_AVATAR_PROMPTS` entries or the dead starter-example copy disclaimer.
  - Assert excluded Stage 2 terms (`/WebRTC/i`, `/Privacy Blur/i`, `/u_cameraOpacity/i`, `/VP8\/VP9\/H\.264/i`, `/Reduced Motion/i`, `/complete screen takeover/i`) remain absent from both `PROMPT_REFINEMENT_SYSTEM_PROMPT` and `buildRefinementMessages().user`.
  - Assert `buildRefinementMessages` enforces `MAX_CUSTOM_PROMPT_LENGTH` cap, strips injected tags, and handles `null`/`undefined`/non-string inputs as empty `<user_prompt>`.

#### Green — Implementation Changes
- Change `MAX_REFINED_PROMPT_LENGTH` to `800`.
- Rewrite `PROMPT_REFINEMENT_SYSTEM_PROMPT` concisely (`< 1250` chars, target brief `~250-450 chars`, under `800`), removing the embedded `STARTER_AVATAR_PROMPTS` list and copy-warning prose while preserving all visual, SDF, mask, talking-mouth, temporal-safety, plain-text-only, and prompt-injection rules.
- Trim `buildRefinementMessages()` to a concise 1-line directive + `<user_prompt>` tags (`< 180` chars overhead) without duplicating system rules.

---

### Phase 2: Condense `SHADER_SYSTEM_PROMPT` (`SPT-3`)

**Target Source**: `src/llm/shader-prompt.js` (`SHADER_SYSTEM_PROMPT`)
**Target Tests**: `tests/shader-prompt.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `SHADER_SYSTEM_PROMPT` keeps every core WebGL2 contract token: `#version 300 es`, `precision highp float;`, `out vec4 fragColor;`, `void main()`, `gl_VertexID`, zero `in` varyings, `vec4(finalCol, 1.0)`, all 15 typed `CUSTOM_SHADER_UNIFORMS` (`${type} ${name}`), `MAX_CUSTOM_GLSL_BYTES`, balanced delimiters, no unclosed `/*`, `float(i)`, constant int loop bounds `<= 96`, math guards (`max(..., 1e-4)`, `clamp(..., -1.0, 1.0)` for `asin`/`acos`, `pow(max(x, 1e-4), y)`, no `normalize(vec3(0.0))`), and `<avatar_description>` / `<refined_prompt>` boundaries.
  - Assert every forbidden token remains present (`texture2D`, `gl_FragColor`, `varying`, `attribute`, `discard`, `while`, `do-while`, `for(;;)`, `#extension`, `recursion`).
  - Assert visual/framing/color/motion contracts remain: single foreground layer `(layerCol, layerAlpha)`, clean negative space (`layerAlpha = 0.0`, no full-frame fbm/fog/grain), multi-part 2D/3D SDFs (`1.5 / max(u_resolution.y, 1.0)`, `0.001` hit threshold, Fresnel), crop-safe `0.28..0.42`, `16:9`/`4:3`/`1:1`/`circular`, `360p`/`480p`/`720p`, `<2px`, `VP8/VP9/H.264`, vivid saturated palettes / cosine ramps / tone-mapping / gamma only on `shaderCol`, temporal safety (`>3 Hz`, strobing, luminance spikes), `yaw=0.0, pitch=0.12, distance=3.6`, `-1.25..1.25`, `2.0..12.0`, `u_angles.x` auto-drift / `sin(u_angles.x)`, `mod(u_time, 628.3185)`, Pause `u_time == 0.0`, Reduced Motion `0.22x` with unscaled audio.
  - Assert audio & presence contracts remain: `float audioOn = u_audioActive * u_audioReact;`, zero-state (`u_audioActive < 0.5`, `u_audio == vec4(0.0)`, FFT `0.0`, waveform `0.5`), `20-160 Hz`, `160-1400 Hz`, `1400-8000 Hz`, `u_beatPulse`, `u_audioTex` (`0.25`, `0.75`, `[0.01, 0.99]`, `u=0.02..0.38`), clamped vocal envelope safe to `u_audioReact == 2.0`, 3 presence states (Audio OFF full-brightness idle, Live Mic Silent standby glow, Speaking clamped response), animal/mammal head-only front-facing non-revolving mask rule (ignoring `u_angles.x` yaw), and animal/mammal 2D/3D SDF mic-driven talking mouth + reactive parts.
  - Assert privacy-first 3-state camera contract remains: Camera OFF default, Privacy Blur ON default (hardware-enforced), always declare/use `u_cameraTex`/`u_cameraActive`/`u_cameraBlur`/`u_cameraOpacity`, `already sRGB`, `do NOT flip screenUv.x`, `clamp(u_cameraOpacity, 0.0, 1.0)`, `0.0` unobstructed camera, never completely cover user when `u_cameraActive > 0.5`, `mix(cam,`, Camera OFF / Privacy Blur ON / Privacy Blur OFF.
- **Sad / boundary / regression paths**:
  - Assert `SHADER_SYSTEM_PROMPT.length < 4000`.
  - Assert single-occurrence deduplication invariants: `0.28..0.42` appears once, `VP8/VP9/H.264` appears once, `complete screen takeover` appears at most once.
  - Remove brittle verbatim-prose assertions for all 7 brand names, dead `"guidance only"` / `"two layers of objects"` phrases, and host-internal trivia (`disables the host Camera Layer compositor`, `webglcontextlost -> Voice Orb`, `context alpha: false`).

#### Green — Implementation Changes
- Rewrite `SHADER_SYSTEM_PROMPT` into 4 terse, non-redundant sections (Visuals/Framing/Motion/Color, Microphone/Voice, Privacy-First Camera, Strict GLSL ES 3.00 Contract & GPU Safety) strictly under `4000` chars, avoiding unnecessary markdown backticks and stating each invariant once.

---

### Phase 3: Condense Generation & Repair User Wrappers + Combined Budget (`SPT-4`, `SPT-5`)

**Target Source**: `src/llm/shader-prompt.js` (`buildGenerationMessages`, `buildRepairMessages`)
**Target Tests**: `tests/shader-prompt.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `buildGenerationMessages("Neon fox", brief)` returns `system === SHADER_SYSTEM_PROMPT`, embeds `<avatar_description>` and `<refined_prompt>`, indicates primary vs. refined hierarchy, ends with `#version 300 es` output reminder, and has wrapper overhead `< 280` chars (excluding description & refined brief lengths).
  - Assert `buildRepairMessages({ description, brokenGlsl, compilerError, attempt: 2, refinedDescription: brief })` returns `system === SHADER_SYSTEM_PROMPT`, includes `attempt 2`, `<avatar_description>`, `<refined_prompt>`, `<compiler_error>`, `<broken_glsl>`, ends with `#version 300 es` output reminder, and has wrapper overhead `< 350` chars (excluding input payload lengths).
  - Assert combined Stage 1 + Stage 2 fixed boilerplate (`PROMPT_REFINEMENT_SYSTEM_PROMPT.length + refinementUserOverhead + SHADER_SYSTEM_PROMPT.length + generationUserOverhead`) is `< 5600` chars.
  - Assert `STARTER_AVATAR_PROMPTS` remains frozen with 4 starter entries.
- **Sad / edge paths**:
  - Assert single-argument `buildGenerationMessages(desc)`, empty `refinedDescription`, and GLSL-rejected `refinedDescription` omit `<refined_prompt>`.
  - Assert tag-injection hardening strips injected `</avatar_description>`, `</refined_prompt>`, `</compiler_error>`, and `</broken_glsl>` tags so each closing tag appears exactly once.
  - Assert `brokenGlsl` is UTF-8 byte-capped at `MAX_CUSTOM_GLSL_BYTES`.
  - Assert `attempt` normalization maps `0`, `-3`, `NaN` -> `1` and `2.9` -> `2`.
  - Assert `null`/non-string inputs produce empty `<avatar_description>` / `<broken_glsl>` and default `"Compilation failed"` `<compiler_error>`.

#### Green — Implementation Changes
- Trim `buildGenerationMessages()` to concise primary/refined directive + XML tags + `#version 300 es` output line (`< 280` chars overhead).
- Trim `buildRepairMessages()` to concise attempt/preservation directive + XML tags + `#version 300 es` output line (`< 350` chars overhead), keeping `<refined_prompt>` forwarding intact.

---

### Phase 4: Extension Sync, Static Checks & Contract Verification (`SPT-6`)

**Target Artifacts**: `extension/lib/llm/shader-prompt.js`
**Target Tests**: `tests/extension-package.test.js`, `tests/src-jsdoc-contract.test.js`, `tests/shader-llm-client.test.js`

#### Verification Steps
1. Run `./build-extension.sh extension` so `extension/lib/llm/shader-prompt.js` matches `src/llm/shader-prompt.js` byte-for-byte.
2. Run static checks (no unit test execution):
   - `deno check src/llm/shader-prompt.js`
   - `deno lint src/llm/shader-prompt.js tests/shader-prompt.test.js`
   - `deno fmt --check src/llm/shader-prompt.js tests/shader-prompt.test.js`
3. Inspect final prompt character/token counts via `deno eval` (measuring boilerplate without running unit tests).
4. Report modified test files (`tests/shader-prompt.test.js`) and exact commands for Luke to run manually:

```bash
./test.sh --check tests/shader-prompt.test.js tests/shader-llm-client.test.js tests/extension-package.test.js tests/src-jsdoc-contract.test.js
```

Full suite:

```bash
./test.sh --check
```

---

## Files / Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `src/llm/shader-prompt.js` | Edit | Tighten `MAX_REFINED_PROMPT_LENGTH` to `800` and condense Stage 1, Stage 2, generation, and repair prompts while preserving every contract requirement |
| `extension/lib/llm/shader-prompt.js` | Rebuild | Synced extension copy generated by `./build-extension.sh extension` |
| `tests/shader-prompt.test.js` | Edit | Replace brittle verbatim-prose assertions with behavioral contracts and enforce tightened character/overhead budgets |
