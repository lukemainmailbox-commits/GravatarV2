# Vibrant, Safe GLSL Prompt Refinement — TDD Implementation Plan

> Specification / natural language plan: [vibrant-safe-glsl-prompt-refinement.plan.md](./vibrant-safe-glsl-prompt-refinement.plan.md)

## Goal

Implement [vibrant-safe-glsl-prompt-refinement.plan.md](./vibrant-safe-glsl-prompt-refinement.plan.md) using strict **Red -> Green -> Refactor** TDD to restore rich color vibrancy, saturation, luminous glow, and creative punch to two-stage custom GLSL shaders while strictly forbidding rapid temporal flashing (>3 Hz), harsh strobing, and sudden full-frame brightness spikes.

## Scope

### In Scope

- `src/llm/shader-prompt.js`: deduplicating `SHADER_SYSTEM_PROMPT`, separating temporal flashing safety (>3 Hz / strobing / abrupt full-frame spikes) from static color vibrancy, enriching `PROMPT_REFINEMENT_SYSTEM_PROMPT` and `buildRefinementMessages`, and clarifying dual-prompt hierarchy in `buildGenerationMessages` (and `buildRepairMessages` if needed).
- `src/llm/shader-llm-client.js`: raising Stage 1 `refineShaderPrompt` temperature from `0.4` to `0.65` while keeping Stage 2 GLSL generation at `0.35`.
- Re-syncing `extension/lib/llm/shader-prompt.js` and `extension/lib/llm/shader-llm-client.js` via `./build-extension.sh extension` and confirming `extension/page-bridge.js` isolation.
- Updating deterministic unit tests in `tests/shader-prompt.test.js` and `tests/shader-llm-client.test.js`.

### Out of Scope

- Removing or bypassing the two-stage refinement flow.
- Editing `src/avatar-engine.js`, `src/shaders/avatar-shaders.js`, `src/shaders/custom-shader-validator.js`, `src/custom-shader-panel.js`, `src/extension/webext-api.js`, `extension/background.js`, or `index.html`.
- Changing `MAX_REFINED_PROMPT_LENGTH` (`1500`) or `MAX_CUSTOM_PROMPT_LENGTH` (`500`).
- Weakening camera visibility (`u_cameraOpacity`, no complete screen takeovers) or temporal flashing safety.

---

## Requirements Traceability Matrix

| ID | Requirement / Behavior | TDD Phase | Source File(s) | Target Test File(s) |
| --- | --- | --- | --- | --- |
| `VIB-1` | Stage 1 vibrant-but-safe GLSL prompt refinement (`PROMPT_REFINEMENT_SYSTEM_PROMPT`, `buildRefinementMessages`) — encourages vivid saturated multi-hue palettes, luminous glows/contrast, and smooth continuous motion; forbids >3 Hz rapid flashing / strobing / abrupt luminance spikes without banning bright saturated colors; targets concise briefs (`400-800` chars, `< 1500` system prompt); free of WebRTC/camera/codec bloat; preserves plain-text non-GLSL contract and `<user_prompt>` hardening | Phase 1 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js` |
| `VIB-2` | Deduplicated, vibrancy-affirming Stage 2 `SHADER_SYSTEM_PROMPT` — eliminates duplicated opening restraint block (stays `< 6800` chars, well below `7500`; `release/1.0.0` baseline evaluated to `6218`), explicitly encourages rich saturated multi-hue palettes / cosine ramps / Fresnel rims / emissive glows while framing photosensitivity strictly around temporal flashing (>3 Hz) / strobing / abrupt full-frame spikes; keeps all existing WebRTC/camera/audio/GLSL ES 3.00 contract assertions passing | Phase 2 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js` |
| `VIB-3` | Dual-prompt hierarchy in `buildGenerationMessages` — frames `<avatar_description>` as primary creative vision and `<refined_prompt>` as GLSL visual/color/technique direction; 100% backward-compatible when refined prompt is omitted, empty, or rejected as GLSL | Phase 3 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js` |
| `VIB-4` | Stage 1 creative temperature (`0.65`) vs Stage 2 deterministic temperature (`0.35`) in `src/llm/shader-llm-client.js` across Gemini, OpenAI, Anthropic, and custom/Ollama providers | Phase 4 | `src/llm/shader-llm-client.js` | `tests/shader-llm-client.test.js` |
| `VIB-5` | Extension `extension/lib/*` sync, `page-bridge.js` isolation, and JSDoc contract verification | Phase 5 | `extension/lib/llm/*` | `tests/extension-package.test.js`, `tests/src-jsdoc-contract.test.js` |

---

## TDD Workflow & Harness Rules

1. **Red**: Write failing deterministic `Deno.test` assertions for each phase before modifying the corresponding source file.
2. **Green**: Make the smallest clean edit satisfying the tests while keeping existing contracts backward-compatible.
3. **Refactor**: Keep prompt copy crisp with zero duplicated warnings, keep code/comments succinct with no file headers, and preserve all JSDoc contracts.
4. **Manual Test Execution**: Per Luke's Coding Harness, do **not** run `deno test` or `./test.sh`; report the updated test file paths and commands for Luke to run manually.

---

## Ordered Phased TDD Implementation Steps

### Phase 1: Stage 1 Vibrant-But-Safe GLSL Prompt (`VIB-1`)
**Target Source**: `src/llm/shader-prompt.js`
**Target Tests**: `tests/shader-prompt.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `PROMPT_REFINEMENT_SYSTEM_PROMPT` stays strictly GLSL-focused (`GLSL ES 3.00`, SDF/raymarching, procedural techniques, lighting/shading, plain-text non-GLSL output contract, no `#version 300 es`, no markdown code fences, `<user_prompt>` isolation).
  - Assert positive vibrancy cues are present: rich/vivid/saturated multi-hue palettes (3–4 harmonious or contrasting colors / cosine ramps), luminous Fresnel rims / emissive glows, bold contrast, and smooth continuous motion (flowing gradients, gentle breathing glows).
  - Assert targeted temporal-only safety wording is present: forbids rapid flashing (`>3 Hz` / `3 Hz`), harsh strobing, and abrupt full-frame luminance spikes while preserving energetic themes (neon, lightning, rave, plasma) via smooth continuous motion.
  - Assert concise brief target (`400`–`800` chars) is mentioned while `MAX_REFINED_PROMPT_LENGTH` remains `1500` and `PROMPT_REFINEMENT_SYSTEM_PROMPT.length < 1500`.
- **Sad / edge paths**:
  - Assert removed non-GLSL bloat stays excluded (`WebRTC`, `Privacy Blur`, `u_cameraOpacity`, `VP8/VP9/H.264`, `Reduced Motion`, `complete screen takeover`) from both `PROMPT_REFINEMENT_SYSTEM_PROMPT` and `buildRefinementMessages("Neon owl mask").user`.
  - Keep existing checks for `</user_prompt>` injection stripping, `MAX_CUSTOM_PROMPT_LENGTH` cap, and `null`/`undefined`/number inputs.

#### Green — Implementation Changes
- Update `PROMPT_REFINEMENT_SYSTEM_PROMPT` and `buildRefinementMessages` in `src/llm/shader-prompt.js` to add positive color/glow/contrast direction, targeted >3 Hz temporal-only flash/strobe protection, and a concise ~400–800 char target while keeping `MAX_REFINED_PROMPT_LENGTH = 1500`.

---

### Phase 2: Deduplicated, Vibrancy-Affirming `SHADER_SYSTEM_PROMPT` (`VIB-2`)
**Target Source**: `src/llm/shader-prompt.js`
**Target Tests**: `tests/shader-prompt.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `SHADER_SYSTEM_PROMPT.length < 6800` (down from `6919` by eliminating duplicated opening bullets, well below `7500`; raised from `< 6200` because `release/1.0.0` baseline evaluated to `6218`).
  - Assert no duplicated framing/takeover/flashing sentences: e.g., `(SHADER_SYSTEM_PROMPT.match(/0\.28\.\.0\.42/g) ?? []).length === 1`, `(SHADER_SYSTEM_PROMPT.match(/VP8\/VP9\/H\.264/g) ?? []).length === 1`, and `(SHADER_SYSTEM_PROMPT.match(/complete screen takeover/gi) ?? []).length <= 1`.
  - Assert positive color/lighting direction is present: rich, saturated, vibrant multi-hue palettes, cosine ramps, luminous Fresnel rims / emissive glows, deep contrast, preserving saturation when tone-mapping (ACES/Reinhard), avoiding muddy/washed-out gray palettes.
  - Assert photosensitivity wording explicitly targets temporal hazards (`>3 Hz` / `3 Hz` rapid flashing, harsh strobing, abrupt full-frame luminance spikes) rather than banning vivid saturated static/smoothly-breathing colors.
  - Preserve every existing assertion in `tests/shader-prompt.test.js` covering WebRTC platforms, multi-resolution, auto-drift, Pause, Reduced Motion, 3 presence states, audio uniforms, all 3 camera states, `u_cameraOpacity`, forbidden tokens, and typed uniform allowlist.

#### Green — Implementation Changes
- Deduplicate the opening block of `SHADER_SYSTEM_PROMPT` in `src/llm/shader-prompt.js` back to a crisp single-pass structure, add the concise vibrancy + temporal-only safety rule, and confirm all existing contract tokens appear cleanly once.

---

### Phase 3: Dual-Prompt Hierarchy in `buildGenerationMessages` (`VIB-3`)
**Target Source**: `src/llm/shader-prompt.js`
**Target Tests**: `tests/shader-prompt.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - When `refinedDescription` is non-empty, assert `buildGenerationMessages(desc, refined)` clearly frames `<avatar_description>` as the primary creative vision and `<refined_prompt>` as GLSL-specific visual/color/technique direction while still embedding both blocks.
- **Backward-compatibility / sad paths**:
  - Assert single-arg `buildGenerationMessages(desc)`, empty `""`, and GLSL-rejected `refinedDescription` omit `<refined_prompt>` completely.
  - Assert `</refined_prompt>` tag injection inside `refinedDescription` still leaves exactly one closing tag.

#### Green — Implementation Changes
- Update the dual-block framing lines in `buildGenerationMessages` (and keep `buildRepairMessages` backward-compatible).

---

### Phase 4: Stage 1 Creative Temperature vs Stage 2 Deterministic Temperature (`VIB-4`)
**Target Source**: `src/llm/shader-llm-client.js`
**Target Tests**: `tests/shader-llm-client.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Update the `refineShaderPrompt` multi-provider test (`gemini`, `openai`, `anthropic`, `custom`/Ollama) to assert Stage 1 sends `temperature: 0.65` (with `maxTokens: 1024`).
  - In the two-stage `generateShader` test, assert call 1 (Stage 1 refinement) sends `temperature: 0.65` and call 2 (Stage 2 GLSL generation) sends `temperature: 0.35`.
- **Sad / edge paths**:
  - Assert `skipRefinement: true` and `repairContext` requests still send `temperature: 0.35` on their single LLM call.

#### Green — Implementation Changes
- Update `refineShaderPrompt` in `src/llm/shader-llm-client.js` to pass `temperature: 0.65` (leaving `buildProviderRequest` default / Stage 2 at `0.35`).

---

### Phase 5: Extension Bundle Sync & Contract Verification (`VIB-5`)
**Target Artifacts**: `extension/lib/llm/shader-prompt.js`, `extension/lib/llm/shader-llm-client.js`, `extension/page-bridge.js`
**Target Tests**: `tests/extension-package.test.js`, `tests/src-jsdoc-contract.test.js`

#### Implementation & Static Verification
- Run `./build-extension.sh extension` so `extension/lib/llm/*` matches `src/llm/*`.
- Run `deno check src/llm/shader-prompt.js src/llm/shader-llm-client.js`.
- Check exact lengths of `PROMPT_REFINEMENT_SYSTEM_PROMPT` (`< 1500`) and `SHADER_SYSTEM_PROMPT` (`< 6800`) and verify `extension/page-bridge.js` still excludes all `src/llm/*` symbols.
- Do not modify `tests/extension-package.test.js` or `tests/src-jsdoc-contract.test.js` unless an export/typedef changes (none are planned).

---

## Files & Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `src/llm/shader-prompt.js` | Edit | Deduplicate `SHADER_SYSTEM_PROMPT`, add positive vibrancy + temporal-only safety wording, enrich Stage 1 prompt, clarify dual-prompt hierarchy in `buildGenerationMessages` |
| `src/llm/shader-llm-client.js` | Edit | Change Stage 1 `refineShaderPrompt` temperature from `0.4` to `0.65` (keep Stage 2 at `0.35`) |
| `extension/lib/llm/shader-prompt.js` | Rebuild | Synced copy produced by `./build-extension.sh extension` |
| `extension/lib/llm/shader-llm-client.js` | Rebuild | Synced copy produced by `./build-extension.sh extension` |
| `tests/shader-prompt.test.js` | Edit | Red -> Green tests for `VIB-1`, `VIB-2`, `VIB-3` |
| `tests/shader-llm-client.test.js` | Edit | Red -> Green tests for `VIB-4` |

---

## Verification

### Automated Tests (run manually by Luke)

```bash
./test.sh --check tests/shader-prompt.test.js tests/shader-llm-client.test.js tests/extension-package.test.js tests/src-jsdoc-contract.test.js
```

Full suite:

```bash
./test.sh --check
```

### Manual Browser Checks

1. Vibrant prompts (`"neon cyberpunk fox"`, `"rainbow crystal prism"`, `"bioluminescent jellyfish"`): verify richer multi-hue saturation, luminous rim glows, and contrast while preserving the user's subject.
2. Hazard-prone prompts (`"electric lightning storm"`, `"rave laser club"`, `"strobe disco ball"`): verify vivid colors and smooth flowing/breathing motion with zero rapid flashing (>3 Hz), harsh strobing, or abrupt full-frame brightness spikes.
3. Camera ON + Privacy Blur OFF: confirm the user remains visible and `u_cameraOpacity == 0.0` reveals the unobstructed camera feed.
4. Confirm Stage 2 (`temperature: 0.35`) continues producing first-pass-compilable GLSL ES 3.00 shaders.
