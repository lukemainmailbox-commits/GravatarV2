# Shader Prompt Architecture (`src/llm/shader-prompt.js`)

[`src/llm/shader-prompt.js`](./src/llm/shader-prompt.js) is the core prompt-engineering module behind Custom AI generation in **GravatarV2 / Shader Avatar**. It guides a user's casual description through a three-step **Refine → Generate → Fix (Repair)** pipeline to produce a valid **WebGL2 GLSL ES 3.00** fragment shader.

All three stages honor the user-selectable **Avatar Type** (`#custom-prompt-mode` in the PWA and extension popup, persisted in `AvatarSettings.custom.promptMode`):

- **`"character"` (`Character / Avatar`, default)** — preserves the proven lean character prompt pair **verbatim** for centered characters, creatures, masks, and emblems.
- **`"scene"` (`Scene / Overlay`)** — a matching lean prompt pair tailored for **full-frame procedural scenes with deep dark skies/voids** that stand alone or layer cleanly over optional camera video via host Blend Modes (modeled on `HORIZON_FRAGMENT_SHADER` in [`src/shaders/avatar-shaders.js`](./src/shaders/avatar-shaders.js)).

The former `basic` / `detailed` prompt mode and `DETAILED_SHADER_GUIDANCE` have been removed; legacy `"basic"` and `"detailed"` values sanitize cleanly to `"character"`.

---

## 1. End-to-End Pipeline Flow

```mermaid
flowchart LR
  User["User Description\n(<= 500 chars)"] --> Mode["Avatar Type\ncharacter (default) | scene"]
  Mode --> SanDesc["sanitizePromptDescription()\nnormalize + strip tags + cap 500"]
  SanDesc --> Refine["Step 1: Refine\nbuildRefinementMessages(desc, { promptMode })\nCHARACTER_REFINEMENT_SYSTEM_PROMPT\nor SCENE_REFINEMENT_SYSTEM_PROMPT"]
  Refine --> SanRef["sanitizeRefinedPrompt()\nreject GLSL + strip tags + cap 800"]
  SanRef -->|"valid brief"| Gen["Step 2: Generate\nbuildGenerationMessages(..., { promptMode })\nCHARACTER_SHADER_SYSTEM_PROMPT\nor SCENE_SHADER_SYSTEM_PROMPT"]
  SanRef -.->|"EMPTY_RESPONSE / INVALID_REFINED_PROMPT\n(fallback: omit refined_prompt)"| Gen
  Gen --> Val["validateCustomGlsl()\nstatic ES 3.00 checks"]
  Val -->|"INVALID_GLSL\n(<= 1 static repair)"| Fix["Step 3: Fix / Repair\nbuildRepairMessages({ ..., promptMode })\nCHARACTER_SHADER_SYSTEM_PROMPT\nor SCENE_SHADER_SYSTEM_PROMPT"]
  Val -->|"valid GLSL"| Gpu["WebGL2 Preview Compile\nengine.setCustomShader()"]
  Gpu -->|"compile error\n(<= 2 GPU repairs)"| Fix
  Fix --> Val
  Gpu -->|"success"| Live["Promote Live Shader"]
```

- Orchestration entry points live in [`src/llm/shader-llm-client.js`](./src/llm/shader-llm-client.js) (`refineShaderPrompt`, `generateShader`), [`extension/background.js`](./extension/background.js), and [`src/custom-shader-panel.js`](./src/custom-shader-panel.js) (`createDirectLlmRunner`, `compileAndPromoteCandidate`).
- All stage transitions are spaced by `MIN_LLM_REQUEST_PAUSE_MS` (`1500` ms) between receiving one response and issuing the next request.
- `generateShader()` resolves `safePromptMode = sanitizeGenerationPromptMode(promptMode)` **before** Stage 1 so Refine, Generate, static-validation repair, and GPU compile repair all use the exact same mode.

---

## 2. Shared Constants, Uniform Contract, Sanitization & Starter Prompts

### Key Constants & Budgets

| Constant | Value / Budget | Source | Purpose |
| --- | --- | --- | --- |
| `GENERATION_PROMPT_MODES` | `["character", "scene"]` | `src/llm/shader-prompt.js` | Frozen allowlist of selectable avatar type modes (mirrored as self-contained `CUSTOM_PROMPT_MODES` in `src/avatar-settings.js` so `extension/page-bridge.js` never bundles `src/llm/*`). |
| `DEFAULT_GENERATION_PROMPT_MODE` | `"character"` | `src/llm/shader-prompt.js` | Default mode when omitted, invalid, or legacy (`"basic"` / `"detailed"`). |
| `CHARACTER_REFINEMENT_SYSTEM_PROMPT` | `< 1900` chars (`1812`) | `src/llm/shader-prompt.js` | Stage 1 prompt for characters/avatars (verbatim legacy `PROMPT_REFINEMENT_SYSTEM_PROMPT`). |
| `SCENE_REFINEMENT_SYSTEM_PROMPT` | `< 1900` chars (`1798`) | `src/llm/shader-prompt.js` | Stage 1 prompt for full-frame procedural scenes with deep dark skies/voids that layer cleanly over optional camera video. |
| `CHARACTER_SHADER_SYSTEM_PROMPT` | `< 3600` chars (`3301`) | `src/llm/shader-prompt.js` | Stage 2/3 prompt for characters/avatars (verbatim legacy `BASIC_SHADER_SYSTEM_PROMPT`). |
| `SCENE_SHADER_SYSTEM_PROMPT` | `< 3800` chars (`3240`) | `src/llm/shader-prompt.js` | Lean Stage 2/3 prompt for full-frame procedural scenes (deep dark skies/voids, omits `u_cameraTex` for host Blend Mode compositing). |
| Combined Stage 1 + Stage 2 boilerplate | `< 5800` (`5479` character), `< 6000` (`5404` scene) | `tests/shader-prompt.test.js` | Keeps prompts fast and reliable on lite cloud and local Ollama models. |
| `MAX_CUSTOM_PROMPT_LENGTH` | `500` chars | `src/shaders/custom-shader-validator.js` | Caps raw user descriptions embedded in `<user_prompt>` and `<avatar_description>`. |
| `MAX_REFINED_PROMPT_LENGTH` | `800` chars | `src/llm/shader-prompt.js` | Caps Stage 1 refined plain-text art-direction briefs embedded in `<refined_prompt>`. |
| `MAX_CUSTOM_GLSL_BYTES` | `24576` bytes (24 KB) | `src/shaders/custom-shader-validator.js` | Caps candidate GLSL size and UTF-8-safe truncation of `<broken_glsl>` during repair. |
| `MIN_LLM_REQUEST_PAUSE_MS` | `1500` ms | `src/llm/shader-llm-client.js` | Minimum cooldown between receiving a response and sending the next LLM request. |

### Allowlisted Uniform Contract (`CUSTOM_SHADER_UNIFORMS` + `CUSTOM_UNIFORM_TYPES`)

Both `CHARACTER_SHADER_SYSTEM_PROMPT` and `SCENE_SHADER_SYSTEM_PROMPT` inject `TYPED_UNIFORM_LIST` dynamically from `CUSTOM_SHADER_UNIFORMS` paired with `CUSTOM_UNIFORM_TYPES`. Shaders may declare **only** the uniforms they use, with these exact types:

| Uniform | Type | Role |
| --- | --- | --- |
| `u_resolution` | `vec2` | Output canvas width and height in pixels. |
| `u_time` | `float` | Animation time in seconds (`0.0` when paused; `0.22x` under Reduced Motion). |
| `u_angles` | `vec2` | Orbit yaw and pitch angles (host auto-drift continuously increments `u_angles.x`). |
| `u_distance` | `float` | Orbit camera distance (`2.0..12.0`, default `3.6`). |
| `u_audio` | `vec4` | Frequency/energy vector: `.x` bass, `.y` mid, `.z` high, `.w` RMS. |
| `u_beatPulse` | `float` | Adaptive bass onset pulse (`0..1`). |
| `u_audioActive` | `float` | `1.0` when live audio is active, `< 0.5` when off. |
| `u_audioReact` | `float` | User reactivity multiplier (`0.0..2.0`). |
| `u_audioTex` | `sampler2D` | `512 × 2` `R8` texture (`u` in `[0.01, 0.99]`: `y = 0.25` FFT `0..1`, `y = 0.75` waveform decoded via `(r - 0.5) * 2.0`). |
| `u_cameraTex` | `sampler2D` | Pre-normalized, upright, sRGB, pre-mirrored camera feed (black when off; hardware-blurred when `u_cameraBlur == 1.0`). |
| `u_cameraActive` | `float` | `1.0` when camera layer is enabled, `0.0` when off. |
| `u_cameraResolution` | `vec2` | Source camera texture resolution. |
| `u_cameraBlur` | `float` | `1.0` when hardware-enforced Privacy Blur is on, `0.0` when off. |
| `u_cameraMirror` | `float` | Mirror state flag (texture is already pre-mirrored). |
| `u_cameraOpacity` | `float` | Shader overlay opacity over camera feed (`0.0..1.0`). |

### Sanitization & Prompt-Injection Defenses

- **`normalizePromptText(value)`**: Returns `""` for non-strings, normalizes `\r\n` / `\r` to `\n`, strips opening/closing delimiter tags (`<avatar_description>`, `<user_prompt>`, `<refined_prompt>`, `<compiler_error>`, `<broken_glsl>`, case-insensitive), and trims whitespace.
- **`sanitizePromptDescription(description)`**: Runs `normalizePromptText` and slices to `MAX_CUSTOM_PROMPT_LENGTH` (`500` chars).
- **`sanitizeRefinedPrompt(refined)`**: Rejects GLSL fences and raw GLSL (`#version 300 es` or `void main(` + `fragColor`), unwraps plain-text fences, normalizes tags/newlines, and caps at `MAX_REFINED_PROMPT_LENGTH` (`800` chars).
- **`truncateUtf8Bytes(text, maxBytes)`**: Truncates `<broken_glsl>` on whole Unicode code points while enforcing `24576` bytes.
- **`sanitizeGenerationPromptMode(mode)`**: Returns `"character"` or `"scene"` when valid; otherwise (including legacy `"basic"` and `"detailed"`) falls back to `DEFAULT_GENERATION_PROMPT_MODE` (`"character"`).

### Built-In Starter Prompts (`STARTER_AVATAR_PROMPTS`)

| Label | Type | Prompt |
| --- | --- | --- |
| **Neon Fox** | Character | `Geometric cybernetic neon fox mask floating in dark space, glowing cyan whiskers pulsing to voice` |
| **Aurora Jelly** | Character | `Bioluminescent deep-sea jellyfish with flowing aurora ribbons and trailing tentacles reacting to speech` |
| **Hologram Owl** | Character | `Minimalist holographic golden owl emblem with concentric audio spectrum rings and subtle scanlines` |
| **Solar Crystal** | Scene | `Floating faceted obsidian and solar-amber crystal core with orbiting harmonic plasma rings` |
| **Neon Highway** | Scene | `Synthwave desert canyon highway racing toward a glowing sliced sunset with neon grid floor and mountain peaks pulsing to voice` |
| **Warp Tunnel** | Scene | `Hyperspace neon warp tunnel of glowing geometric rings rushing into a pitch-black starlit void, tunnel speed and ring brightness pulsing to voice` |

---

## 3. Step 1 — Refine (`buildRefinementMessages`)

`buildRefinementMessages(description, { promptMode } = {})` selects the Stage 1 prompt matching the active **Avatar Type**:

- **`CHARACTER_REFINEMENT_SYSTEM_PROMPT`** (`"character"`, default — verbatim legacy `PROMPT_REFINEMENT_SYSTEM_PROMPT`):
  - Single crisp, centered foreground subject over clean negative space (`1:1`, `4:3`, `16:9` call-tile clarity).
  - Multi-part compound 2D SDFs or lightweight 3D raymarched SDFs with AA edges and Fresnel rims; zero fog/grain/static/busy backdrops.
  - Continuous idle motion + unmistakable voice reactivity, no `> 3 Hz` strobing.
  - Conditional symmetric, head-radius-relative facial SDFs (front-facing, non-revolving for animal/mammal heads) only when explicitly requested.
- **`SCENE_REFINEMENT_SYSTEM_PROMPT`** (`"scene"`):
  - Cohesive full-frame procedural scene with deep dark skies/voids and vivid glowing elements that stands alone or layers cleanly over optional camera video (`~250–450` chars, max `800`).
  - **4 clean depth layers**: deep dark sky gradient/stars/clouds, bold horizon focal landmark legible at `1:1`/`4:3`/`16:9` call-tile sizes, perspective ground/road/water or sculpted terrain, and smooth horizon fog. Keep upper/open space dark so glowing elements pop and layer cleanly over camera video. Zero raw grain, static, or visual clutter.
  - Analytic ground planes/perspective grids, lightweight heightfields (`<= 3` ridged/FBM octaves), and distance-scaled anti-aliased lines.
  - Continuous smooth idle travel/ambient motion + spatial audio reactivity (terrain/ridge lift, horizon waveform/spectrum ribbons, road/grid pulse, sky/sun halo bloom), no `> 3 Hz` strobing.
  - Explicitly forbids adding unrequested faces, characters, or masks.

Both Stage 1 prompts exclude Stage 2-only terms (`WebRTC`, `Privacy Blur`, `u_cameraOpacity`, `VP8/VP9/H.264`, `Reduced Motion`, `complete screen takeover`).

### User Message Wrapper

```text
Refine into a plain-text GLSL visual brief (~250-450 chars, max 800; no GLSL or code fences):
<user_prompt>
{sanitizePromptDescription(description)}
</user_prompt>
```

---

## 4. Step 2 — Generate (`buildGenerationMessages`)

`buildGenerationMessages(description, refinedDescription = "", { promptMode } = {})` sends:

### Character / Avatar (`CHARACTER_SHADER_SYSTEM_PROMPT` — verbatim legacy `BASIC_SHADER_SYSTEM_PROMPT`)

- Core WebGL2 GLSL ES 3.00 contract, fullscreen triangle zero `in` varyings, aspect-corrected UVs, optional `TYPED_UNIFORM_LIST`.
- `REQUIRED VOICE REACTIVITY` (`audioOn` and `voice` formula driving geometry/scale/glow/talking mouth, full-brightness idle motion when `u_audioActive < 0.5`).
- Conditional mirrored **Facial SDFs** (`q = vec2(abs(p.x), p.y)`) and stark **Facial Contrast** rules when faces/characters/animals are requested; otherwise zero facial features.
- Math safety guards (`pow(max(x, 1e-4), y)`, `max(d, 1e-4)`, `clamp(..., -1.0, 1.0)` for `asin`/`acos`, never `normalize(vec3(0.0))`), `<= 48` raymarch steps, single `FORBIDDEN:` line.

### Scene / Overlay (`SCENE_SHADER_SYSTEM_PROMPT`)

- Identical lean WebGL2 GLSL ES 3.00 contract, math safety guards, and single `FORBIDDEN:` line (no Detailed-only WebRTC / `0.28..0.42` / `ACES` / `VP8/VP9/H.264` / `Privacy Blur` / `layerAlpha = 0.0` boilerplate and no facial-SDF rules).
- `REQUIRED VOICE REACTIVITY` with explicit **`u_audioTex` row layout** (`u` in `[0.01, 0.99]`: `y=0.25` FFT `0..1`, `y=0.75` waveform `(texture(u_audioTex, vec2(u, 0.75)).r - 0.5) * 2.0`), driving spatial scene elements.
- **`Scene Craft & Layer Compositing`**: Keep skies and negative space deep dark (`vec3(0.0)`, not washed-out gray/white) and explicitly **omit `u_cameraTex`** so the host `COMPOSITE_FRAGMENT_SHADER` retains Blend Mode control (`Screen`, `Additive`, `Luma Key`, `Normal`, `Overlay`) when optional camera video is enabled (declaring `u_cameraTex` sets `customHandlesCamera = true` in `src/avatar-engine.js` and bypasses host Blend Modes). Follow the 4-layer depth order, analytic plane (`t = -ro.y / min(rd.y, -1e-4)`) or damped heightfield raymarching (`if (rd.y < 0.25)` skip, `<= 3` noise/ridged-FBM octaves, `t += max(0.08, (p.y - h) * 0.5)`, 2–3 binary-refinement steps, `<= 64` steps), distance-scaled grid widths (`0.015 + 0.002 * t` or `fwidth`), exponential fog (`1.0 - exp(...)`), forward `+Z` scroll via `mod(u_time, 628.3185) * speed`, and **`u_angles.x` auto-drift guard** (never orbit 360°; use bounded sway `sin(u_angles.x) * 0.35` or omit `u_angles`).

### User Message Wrapper

```text
Generate the avatar shader (<avatar_description> = primary intent; <refined_prompt> = visual direction):
<avatar_description>
{safeDesc}
</avatar_description>

<refined_prompt>
{safeRefined}
</refined_prompt>

Output ONLY complete GLSL starting with #version 300 es.
```

---

## 5. Step 3 — Fix / Repair (`buildRepairMessages`)

When generated GLSL fails static validation (`<= 1` auto-repair pass) or WebGL2 preview compilation (`<= 2` auto-repair passes), Stage 3 skips Stage 1 and sends the **same mode-matched system prompt** (`CHARACTER_SHADER_SYSTEM_PROMPT` or `SCENE_SHADER_SYSTEM_PROMPT`) plus:

```text
Repair attempt {safeAttempt}: fix all errors, preserving concept, audio, and camera compositing:
<avatar_description>
{safeDesc}
</avatar_description>

<refined_prompt>
{safeRefined}
</refined_prompt>

<compiler_error>
{safeErr}
</compiler_error>

<broken_glsl>
{safeGlsl}
</broken_glsl>

Output ONLY corrected GLSL starting with #version 300 es.
```

---

## 6. Stage-by-Stage Summary

| Aspect | Step 1: Refine | Step 2: Generate | Step 3: Fix (Repair) |
| --- | --- | --- | --- |
| **Builder Function** | `buildRefinementMessages(desc, { promptMode })` | `buildGenerationMessages(desc, brief, { promptMode })` | `buildRepairMessages({ ..., promptMode })` |
| **Character System Prompt** | `CHARACTER_REFINEMENT_SYSTEM_PROMPT` (`< 1900`) | `CHARACTER_SHADER_SYSTEM_PROMPT` (`< 3600`) | `CHARACTER_SHADER_SYSTEM_PROMPT` (`< 3600`) |
| **Scene System Prompt** | `SCENE_REFINEMENT_SYSTEM_PROMPT` (`< 1900`) | `SCENE_SHADER_SYSTEM_PROMPT` (`< 3800`) | `SCENE_SHADER_SYSTEM_PROMPT` (`< 3800`) |
| **User Prompt Tags** | `<user_prompt>` | `<avatar_description>`, optional `<refined_prompt>` | `<avatar_description>`, optional `<refined_prompt>`, `<compiler_error>`, `<broken_glsl>` |
| **Model Parameters** | `temp 0.65`, `maxTokens 2048` (Gemini) / `1024` (others), Gemini `thinkingLevel: "LOW"` | `temp 0.35`, `maxTokens 8192`, Gemini `thinkingLevel: "MEDIUM"` | `temp 0.35`, `maxTokens 8192`, Gemini `thinkingLevel: "MEDIUM"` (skips Stage 1) |
| **Sanitization / Caps** | Input `<= 500`; output `<= 800`; rejects GLSL | Input `<= 500`; refined `<= 800`; output checked by `validateCustomGlsl()` (`<= 24576` bytes) | Error `<= 2000`; broken GLSL UTF-8 truncated to `24576` bytes; `attempt >= 1` |
| **Legacy Mode Fallback** | `"basic"` / `"detailed"` / invalid → `"character"` | `"basic"` / `"detailed"` / invalid → `"character"` | `"basic"` / `"detailed"` / invalid → `"character"` |
