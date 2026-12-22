# Shader Prompt Context Improvement — TDD Implementation Plan

> Specification / natural language plan: [shader-prompt-context-improvement.plan.md](./shader-prompt-context-improvement.plan.md)

## Goal

Implement [shader-prompt-context-improvement.plan.md](./shader-prompt-context-improvement.plan.md) using strict **Red -> Green -> Refactor** TDD so `src/llm/shader-prompt.js` gives LLMs accurate, compact WebRTC, privacy, accessibility, motion, audio/camera, and WebGL2 GLSL ES 3.00 context aligned with `PRODUCT_VISION.md` and `src/avatar-engine.js`, while hardening message sanitization and keeping extension artifacts synced.

## Scope

### In Scope

- Updating `SHADER_SYSTEM_PROMPT`, `sanitizePromptDescription`, `buildGenerationMessages`, and `buildRepairMessages` in `src/llm/shader-prompt.js` (preserving all exported names and signatures).
- Expanding `tests/shader-prompt.test.js` with deterministic happy-path, sad-path, edge-case, and budget tests covering every prompt requirement.
- Re-syncing `extension/lib/llm/shader-prompt.js` (and optional `dist/{cws,firefox,safari}` packages) via `./build-extension.sh`.

### Out of Scope

- Changing `src/avatar-engine.js`, `src/shaders/avatar-shaders.js`, `src/shaders/custom-shader-validator.js`, or `src/llm/shader-llm-client.js`.
- Changing `STARTER_AVATAR_PROMPTS` or `extension/popup.html` starter chips.
- Sending any camera frames, microphone audio, or call metadata to LLM endpoints.
- Changing standalone `index.html` or PWA files (`sw.js`, `dist/pwa/`).

---

## Requirements Traceability Matrix

| ID | Requirement / Behavior | TDD Phase | Source File(s) | Target Test File(s) |
| --- | --- | --- | --- | --- |
| `PRM-1` | Product vision & call-presentation ergonomics: Meet/Zoom/Discord/Teams/Slack Huddles/Jitsi/Gather, `360p`/`480p`/`720p` UV-relative widths, Pause (`u_time == 0.0`), Reduced Motion (`0.22x` `u_time` vs. unscaled audio clamping), `mod(u_time, 628.3185)` wrapping, yaw auto-drift & `(0.0, 0.12, 3.6)` default camera, and 3 audio presence states | Phase 1 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js` |
| `PRM-2` | Real-time microphone & speech contract: Hz bands, `0.25`/`0.75` `u_audioTex` rows, `[0.01, 0.99]` safe UVs, `audioOn = u_audioActive * u_audioReact`, clamped vocal envelope for `u_audioReact` up to `2.0`, muted/off zero-state behavior | Phase 2 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js` |
| `PRM-3` | Privacy-first camera & opacity contract: Camera starts OFF & Privacy Blur starts ON in hardware, opaque `vec4(..., 1.0)` under `alpha: false`, no double-mirroring `u_cameraMirror`, unambiguous mandatory `u_cameraTex` rule (no contradictory omission branch), seamless live `u_cameraActive` toggle, never covering user, `0.0` unobstructed camera, sRGB handling | Phase 3 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js` |
| `PRM-4` | Strict WebGL2 GLSL ES 3.00 compilation, typed uniform allowlist & GPU safety: all 15 `CUSTOM_SHADER_UNIFORMS` with explicit GLSL types, zero `in` varyings, forbid `texture2D`/`gl_FragColor`/`varying`/`attribute`, explicit float literals/casts, `24576`-byte (`24 KB`) cap, `void main()`, bounded loops `<= 96` & `webglcontextlost` TDR prevention, `pow(max(x, 1e-4), y)` NaN safety, and `< 7500`-char prompt budget | Phase 4 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js` |
| `PRM-5` | Message builder & sanitization hardening: strip `</?avatar_description>`, `</?compiler_error>`, `</?broken_glsl>`, normalize `\r\n`, cap `brokenGlsl` to `MAX_CUSTOM_GLSL_BYTES`, normalize invalid/`0`/negative `attempt` to `>= 1`, handle `null`/`undefined`/non-string inputs cleanly, reinforce GLSL ES 3.00 & camera/opacity rules | Phase 5 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js` |
| `PRM-6` | Extension bundle sync & security boundary: `extension/lib/llm/shader-prompt.js` matches `src/llm/shader-prompt.js` byte-for-byte; `extension/page-bridge.js` excludes `SHADER_SYSTEM_PROMPT` / `src/llm/*` | Phase 6 | `extension/lib/llm/shader-prompt.js` | `tests/extension-package.test.js` |

---

## TDD Workflow & Harness Rules

1. **Red**: Add failing deterministic `Deno.test` assertions for each phase's happy and sad/edge paths before editing `src/llm/shader-prompt.js`.
2. **Green**: Apply the smallest clean update to `src/llm/shader-prompt.js` that satisfies every assertion while preserving backward-compatible phrasing for all existing tests in `tests/shader-prompt.test.js`.
3. **Refactor**: Keep prompt prose tight and under `< 7500` characters, avoid duplicate strings, keep code comments minimal and intent-focused, and add zero file header comments.
4. **Manual Test Execution**: Per Luke's Coding Harness, do **not** run `deno test` / `./test.sh` automatically; list the updated test file paths and commands so Luke runs them manually.

---

## Ordered Phased TDD Implementation Steps

### Phase 1: Presentation, Multi-Resolution, Motion, Auto-Drift & Presence States (`PRM-1`)
**Target Source**: `src/llm/shader-prompt.js`
**Target Tests**: `tests/shader-prompt.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `SHADER_SYSTEM_PROMPT` names the target call platforms (Google Meet, Zoom, Discord, Teams, Slack Huddles, Jitsi, Gather) and retains WebRTC, square/circular crop-safe framing (`0.28..0.42`), VP8/VP9/H.264, and photosensitivity/strobing guidance.
  - Assert `SHADER_SYSTEM_PROMPT` documents multi-resolution outputs (`360p`, `480p`, `720p`) and UV-relative/pixel-soft widths (`1.5 / max(u_resolution.y, 1.0)`).
  - Assert `SHADER_SYSTEM_PROMPT` documents `DEFAULT_CUSTOM_CAMERA` hero front view (`0.0`, `0.12`, `3.6`), pitch bounds (`-1.25..1.25`), distance bounds (`2.0..12.0`), yaw auto-drift guidance (`u_angles.x`), and `mod(u_time, 628.3185)` phase wrapping.
  - Assert `SHADER_SYSTEM_PROMPT` covers Pause (`u_time == 0.0` complete stateless frame), Reduced Motion (`0.22x` `u_time` while audio remains unscaled), and all 3 audio presence states (Audio OFF full brightness, Live Mic Silent/Listening standby glow, Live Mic Speaking expressive response).
- **Regression guard**:
  - Confirm existing regexes for `WebRTC`, `square.*circular|circular.*square`, `VP8\/VP9\/H\.264`, and `strobing|photosensitivity` continue to match.

#### Green — Implementation Changes
- Update Opening Context and Section 1 (`1. VIDEO-CALL PRESENTATION, FRAMING, MOTION & COMFORT`) in `SHADER_SYSTEM_PROMPT`.

---

### Phase 2: Microphone Voice Envelope & Safe Audio Sampling Semantics (`PRM-2`)
**Target Source**: `src/llm/shader-prompt.js`
**Target Tests**: `tests/shader-prompt.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `SHADER_SYSTEM_PROMPT` retains exact Hz bands (`20-160 Hz`, `160-1400 Hz`, `1400-8000 Hz`), `audioOn = u_audioActive * u_audioReact`, `u_audioTex` rows `0.25` and `0.75`, and speech FFT focus `u=0.02..0.38`.
  - Assert `SHADER_SYSTEM_PROMPT` specifies safe UV bounds `[0.01, 0.99]` for `u_audioTex` sampling and a clamped vocal envelope suitable up to `u_audioReact == 2.0`.
- **Sad / edge path**:
  - Assert `SHADER_SYSTEM_PROMPT` explains the zero-state when audio is off, muted, or opted out (`u_audioActive < 0.5`, `u_audio == vec4(0.0)`, FFT `0.0`, waveform `0.5`).

#### Green — Implementation Changes
- Tighten Section 2 (`2. REAL-TIME MICROPHONE & VOICE INPUTS`) in `SHADER_SYSTEM_PROMPT`.

---

### Phase 3: Privacy-First Camera Layer, Opaque Output & Unambiguous Opacity Contract (`PRM-3`)
**Target Source**: `src/llm/shader-prompt.js`
**Target Tests**: `tests/shader-prompt.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `SHADER_SYSTEM_PROMPT` states Camera starts OFF by default and Privacy Blur starts ON by default (hardware-enforced before sampling).
  - Assert `SHADER_SYSTEM_PROMPT` retains `Camera OFF`, `Privacy Blur ON`, `Privacy Blur OFF`, `never completely cover`, `disables the host Camera Layer compositor`, `clamp(u_cameraOpacity, 0.0, 1.0)`, `0.0 MUST reveal the unobstructed camera feed`, `mix(cam,`, and `already sRGB`.
  - Assert `SHADER_SYSTEM_PROMPT` warns not to double-mirror `screenUv.x` (since `u_cameraMirror` is already applied) and requires seamless live toggling when `u_cameraActive` switches between `1.0` and `0.0`.
- **Sad / ambiguity guard**:
  - Assert the contradictory bullet `Procedural shaders omitting u_cameraTex` is **not** present in `SHADER_SYSTEM_PROMPT` so the mandatory `u_cameraTex` contract stays unambiguous.

#### Green — Implementation Changes
- Update Section 3 (`3. PRIVACY-FIRST REAL-TIME CAMERA / WEBCAM INPUTS & OPACITY (CRITICAL)`) and remove bullet `d)`.

---

### Phase 4: Strict GLSL ES 3.00 Compilation, Typed Uniforms, GPU Safety & Prompt Budget (`PRM-4`)
**Target Source**: `src/llm/shader-prompt.js`
**Target Tests**: `tests/shader-prompt.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert every uniform in `CUSTOM_SHADER_UNIFORMS` appears in `SHADER_SYSTEM_PROMPT` paired with its exact GLSL type (e.g., `vec2 u_resolution`, `float u_time`, `vec2 u_angles`, `float u_distance`, `vec4 u_audio`, `float u_beatPulse`, `float u_audioActive`, `float u_audioReact`, `sampler2D u_audioTex`, `sampler2D u_cameraTex`, `float u_cameraActive`, `vec2 u_cameraResolution`, `float u_cameraBlur`, `float u_cameraMirror`, `float u_cameraOpacity`).
  - Assert `SHADER_SYSTEM_PROMPT` specifies `#version 300 es`, `precision highp float;`, `out vec4 fragColor;`, `void main()`, opaque output `vec4(..., 1.0)` (`alpha: false`), no `in` varyings from the `gl_VertexID` fullscreen triangle, explicit float literals, `MAX_CUSTOM_GLSL_BYTES` (`24576`) limit, loop limit `<= 96`, `webglcontextlost` TDR note, and `pow(max(x, 1e-4), y)` NaN safety.
- **Sad / constraint guards**:
  - Assert `SHADER_SYSTEM_PROMPT` explicitly forbids WebGL1 legacy identifiers (`texture2D`, `gl_FragColor`, `varying`, `attribute`) alongside `while`, `do-while`, `for(;;)`, `#extension`, and recursion.
  - Assert `SHADER_SYSTEM_PROMPT.length < 7500` so prompt token cost stays compact for `gemini-3.5-flash-lite`, `gpt-4o-mini`, Anthropic Claude, and local Ollama models.

#### Green — Implementation Changes
- Import `MAX_CUSTOM_GLSL_BYTES` in `src/llm/shader-prompt.js`.
- Define a `CUSTOM_UNIFORM_TYPES` map keyed by `CUSTOM_SHADER_UNIFORMS` and render the typed uniform allowlist dynamically.
- Update Section 4 (`4. STRICT WEBGL2 GLSL ES 3.00 CONTRACT, COMPILATION & PERFORMANCE`) and opening fullscreen-triangle note.

---

### Phase 5: Sanitization, Generation & Repair Message Builder Hardening (`PRM-5`)
**Target Source**: `src/llm/shader-prompt.js`
**Target Tests**: `tests/shader-prompt.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `sanitizePromptDescription` normalizes `\r\n`/`\r` to `\n`, strips `<avatar_description>`, `</avatar_description>`, `<compiler_error>`, `</compiler_error>`, `<broken_glsl>`, and `</broken_glsl>`, trims whitespace, and caps at `MAX_CUSTOM_PROMPT_LENGTH`.
  - Assert `buildGenerationMessages` embeds sanitized `<avatar_description>` and reinforces opaque `alpha = 1.0`, no `in` varyings / WebGL1 syntax, and `u_cameraTex` / `u_cameraOpacity` blending.
  - Assert `buildRepairMessages` preserves original description, compiler error, broken GLSL, attempt number, and reinforces framing, auto-drift readability, opaque output, voice/camera reactivity, and `u_cameraTex` / `u_cameraOpacity` compositing.
- **Sad / edge paths**:
  - Assert `sanitizePromptDescription(null)`, `sanitizePromptDescription(undefined)`, and `sanitizePromptDescription(12345)` return `""`.
  - Assert `buildRepairMessages` strips injected `</compiler_error>` and `</broken_glsl>` closing tags (leaving exactly 1 closing tag per delimiter block).
  - Assert `buildRepairMessages` caps oversized `brokenGlsl` (`> MAX_CUSTOM_GLSL_BYTES`) to `<= MAX_CUSTOM_GLSL_BYTES` bytes.
  - Assert `buildRepairMessages` normalizes `attempt: 0`, `attempt: -3`, `attempt: NaN`, and `attempt: 2.9` to positive integers (`>= 1`, e.g., `attempt 1` / `attempt 2`).

#### Green — Implementation Changes
- Extract a concise delimiter-stripping & newline-normalizing helper in `src/llm/shader-prompt.js`.
- Reuse it inside `sanitizePromptDescription` and `buildRepairMessages` (capping `brokenGlsl` cleanly within `MAX_CUSTOM_GLSL_BYTES` bytes without cutting mid-surrogate/multi-byte if using byte truncation or simple length check + TextEncoder safety, and normalizing `attempt`).
- Update reminder lines in `buildGenerationMessages` and `buildRepairMessages`.

---

### Phase 6: Extension Artifact Sync & Isolation Verification (`PRM-6`)
**Target Artifacts**: `extension/lib/llm/shader-prompt.js`, optional `dist/{cws,firefox,safari}`
**Target Tests**: `tests/extension-package.test.js`

#### Steps
- Run `./build-extension.sh extension` (or `./build-extension.sh --no-xcode` to refresh CWS, Firefox, and Safari bundles) so `extension/lib/llm/shader-prompt.js` matches `src/llm/shader-prompt.js`.
- Confirm existing assertions in `tests/extension-package.test.js` cover byte-sync and `extension/page-bridge.js` excluding `SHADER_SYSTEM_PROMPT` / `src/llm/*`.

---

## Files & Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `src/llm/shader-prompt.js` | Edit | Typed uniform contract, enriched system prompt, hardened sanitization and generation/repair builders |
| `extension/lib/llm/shader-prompt.js` | Rebuild | Synced copy produced by `scripts/build-extension.js` |
| `dist/{cws,firefox,safari}` | Optional rebuild | Packaged bundles via `./build-extension.sh --no-xcode` |
| `tests/shader-prompt.test.js` | Edit | Expanded Red -> Green TDD unit tests for `PRM-1` through `PRM-5` |

---

## Verification

### Automated Tests (run manually by Luke)

```bash
./test.sh --check tests/shader-prompt.test.js tests/shader-llm-client.test.js tests/extension-package.test.js
```

Full suite:

```bash
./test.sh --check
```

### Manual Browser Checks

1. Generate avatars from short creative descriptions (no technical hints) and verify first-pass WebGL2 compilation with zero avoidable WebGL1/varying/type errors.
2. Check framing at `360p`, `480p`, `720p`, and circular tiles; check hero front view and yaw auto-drift readability; check **Pause** (`u_time == 0.0`) and **Reduce Motion**.
3. Verify Audio OFF / Live Silent / Live Speaking presence states and Camera OFF / Camera ON + Privacy Blur ON / Camera ON + Privacy Blur OFF with `u_cameraOpacity` smoothly fading from `0.0` (unobstructed camera) to `1.0`.
