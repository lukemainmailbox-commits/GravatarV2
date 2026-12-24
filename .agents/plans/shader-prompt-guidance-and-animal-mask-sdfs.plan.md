# Shader Prompt Guidance-Only Examples, 2D/3D SDF Shapes & Animal/Mammal Head Mask Plan

## Goal

Update `src/llm/shader-prompt.js` so the LLM treats all provided code snippets and starter examples as guidance only (preventing verbatim copying and double-layered object painting unless the provided code matches the user's prompt exactly), aims to construct 2D/3D SDFs that directly reflect the user's request, and restricts revolving/rotation **only** when the user requests an avatar representing the head of an animal or mammal so it remains front-facing and acts as a mask for the user.

## Problem Summary & Root Causes

1. **Literal copying / stacking of provided code & examples into two layers**:
   - `PROMPT_REFINEMENT_SYSTEM_PROMPT` currently ends with `"Here are some examples of what we want you to generate:"` followed by `STARTER_AVATAR_PROMPTS` (Neon Fox, Aurora Jelly, Hologram Owl, Solar Crystal) without explicitly instructing the refiner not to copy or mix example motifs into unrelated user requests.
   - `SHADER_SYSTEM_PROMPT` includes inline GLSL snippets and compositing/aura/emblem examples (`mix(cam, shaderCol, op * mask)`, `halo, edge/shoulder aura`, etc.) without stating that provided code and examples are guidance only and must not be copied verbatim or stacked alongside the user's subject, causing the model to sometimes paint two overlapping layers of objects.
2. **Shape fidelity & revolving animal/mammal head masks**:
   - Both Stage 1 and Stage 2 should aim where possible to compose **2D/3D SDFs that directly reflect the shape of the user's request** as a single crisp foreground subject.
   - `SHADER_SYSTEM_PROMPT` currently instructs Stage 2 unconditionally to `"Auto-drift u_angles.x when idle (360-readable 3D or sin(u_angles.x)-bounded parallax)"`, and `src/avatar-engine.js` continuously increments `customTarget.yaw += dt * drift` while idle.
   - When a user specifically requests an avatar that is the **head of an animal or mammal** (e.g., fox head, cat mask, wolf head, bear face), revolving or orbiting it via `u_angles.x` turns the head sideways or away from the viewer instead of acting as a front-facing mask for the user. Other avatars (general 3D objects, emblems, or non-head creatures) should not carry this revolving restriction.

## Scope

### In Scope

- `src/llm/shader-prompt.js`:
  - **`PROMPT_REFINEMENT_SYSTEM_PROMPT`**:
    - Clarify that the listed starter examples (`STARTER_AVATAR_PROMPTS`) are **guidance only** for style and specificity and must **not** be copied or blended into the refined brief (which can lead to two competing subjects/layers) unless the user's prompt matches an example exactly, in which case use it directly.
    - Emphasize aiming to construct **2D/3D SDFs that reflect the shape of the user's request** across custom avatars where possible.
    - Add a scoped mask orientation rule: **only** when the user requests an avatar that would be the **head of an animal or mammal**, instruct Stage 2 not to revolve/rotate it and to keep it front-facing in the same direction as the user so the resulting SDFs act as a mask (using subtle breathing, blinking, ear/whisker motion, or voice-reactive glow rather than revolving). Do not apply this revolving restriction to other avatar types.
    - Stay within the existing Stage 1 character budget (`< 2500` chars; current length is `1990`, leaving `~510` chars of headroom) and continue excluding Stage 2-only terms (`WebRTC`, `Privacy Blur`, `u_cameraOpacity`, `VP8/VP9/H.264`, `Reduced Motion`, `complete screen takeover`).
  - **`SHADER_SYSTEM_PROMPT`**:
    - Add an explicit **guidance-only code/examples rule** in Section 1: all code snippets and examples provided in the prompt are for **guidance only** and must **not** be copied verbatim into the generated shader or combined alongside the user's subject to paint two layers of objects, **unless** the provided code matches the user's prompt exactly, in which case use the provided code directly (while always adhering to the mandatory GLSL ES 3.00, uniform allowlist, and camera compositing contracts).
    - Reinforce in Section 1 that custom shaders should aim where possible to compose **2D/3D SDFs that reflect the shape of the user's request** as one coherent foreground layer.
    - Add a scoped **animal/mammal head mask orientation rule** in Section 1: **only** when the user requests an avatar that would be the **head of an animal or mammal**, **do not revolve, spin, or orbit** it (ignore `u_angles.x` yaw auto-drift and avoid turntable/Y-axis rotation) so it **always faces in the same direction as the user** and the resulting SDFs act as a mask for the user (animate via subtle breathing, ear/whisker twitches, eye shimmer, or voice-reactive pulses instead).
    - Qualify the existing `Orbit, auto-drift & timing` bullet in Section 1 so `u_angles.x` auto-drift / 360-readable orbiting remains the default for general avatars and is withheld only for animal/mammal head masks, while preserving every existing contract token (`DEFAULT_CUSTOM_CAMERA (yaw=0.0, pitch=0.12, distance=3.6)`, `-1.25..1.25`, `2.0..12.0`, `Auto-drift u_angles.x`, `sin(u_angles.x)`, `mod(u_time, 628.3185)`, `u_time == 0.0`, `Pause`, `Reduced Motion`, `0.22x`).
    - Stay strictly within the existing deduplicated character budget (`< 6800` chars, well below `7500`; current length is `6045`, leaving `~755` chars of headroom) and preserve all existing single-occurrence and uniform/safety assertions.
  - **`buildGenerationMessages` & `buildRepairMessages`**:
    - Concisely reinforce single-layer rendering (aiming for 2D/3D SDFs matching only the user's subject, with no duplicate/extra example object layers) in `buildGenerationMessages`.
    - Preserve front-facing non-revolving orientation specifically when repairing an animal/mammal head mask alongside existing preservation cues in `buildRepairMessages`.
- Re-syncing `extension/lib/llm/shader-prompt.js` via `./build-extension.sh extension`.
- Adding deterministic unit tests in `tests/shader-prompt.test.js` covering the guidance-only code/example rules, exact-match exception, single-layer anti-duplication wording, general 2D/3D SDF shape direction, animal/mammal head-only non-revolving mask rule, character budgets, and backward compatibility.

### Out of Scope

- Changing `src/avatar-engine.js` runtime uniform delivery (`u_angles` auto-drift stays intact for general 3D shaders and built-in avatars).
- Changing `src/llm/shader-llm-client.js` provider logic, temperatures, or token limits.
- Changing `src/shaders/custom-shader-validator.js` or `STARTER_AVATAR_PROMPTS` entries.
- Restricting rotation/orbiting on non-head avatars (such as floating crystals, abstract orbs, emblems, or full-body creatures).
- Adding face-tracking / landmark detection (MediaPipe, etc.) — masks align front-facing in crop-safe centered UV space.
- Weakening camera privacy/visibility rules (`u_cameraOpacity == 0.0` unobstructed camera feed, no complete screen takeovers) or temporal photosensitivity limits (`>3 Hz` flashing / strobing).

## Edge Cases & Pitfalls to Account For

1. **Mandatory contract vs. guidance-only snippets**: The guidance-only rule must clearly distinguish illustrative code/example snippets from mandatory WebGL2 GLSL ES 3.00 contract requirements (`#version 300 es`, `precision highp float;`, `out vec4 fragColor;`, typed uniforms, `u_cameraTex` / `u_cameraOpacity` compositing) so the LLM does not skip required boilerplate.
2. **Exact-match exception**: When the user's prompt literally matches a provided example or snippet (for example, clicking a starter chip like `"Neon Fox"` or requesting a snippet's exact behavior), the LLM is explicitly permitted to use the provided code/example directly — still as one unified foreground layer, never duplicated into two layers.
3. **Narrow scope of the revolving restriction**: Only restrict revolving/rotation when the requested avatar is the **head of an animal or mammal** (acting as a mask for the user). Do not freeze rotation for non-head avatars (e.g., floating crystals, jellyfish, abstract emblems, or full-body figures).
4. **Engine-driven `u_angles.x` idle drift**: Because `src/avatar-engine.js` increments `customTarget.yaw += dt * drift` while idle, `SHADER_SYSTEM_PROMPT` must explicitly tell Stage 2 to ignore `u_angles.x` yaw rotation/orbiting specifically when generating an animal/mammal head mask so it remains locked front-facing.
5. **Prompt length & exclusion regressions**:
   - `PROMPT_REFINEMENT_SYSTEM_PROMPT.length` must remain `< 2500` and must NOT contain any Stage 2 excluded terms (`WebRTC`, `Privacy Blur`, `u_cameraOpacity`, `VP8/VP9/H.264`, `Reduced Motion`, `complete screen takeover`).
   - `SHADER_SYSTEM_PROMPT.length` must remain `< 6800` (and `< 7500`) with zero duplication of `0.28..0.42`, `VP8/VP9/H.264`, or `complete screen takeover`.
   - `PROMPT_REFINEMENT_SYSTEM_PROMPT` must keep the exact header `"Here are some examples of what we want you to generate:"` and all four `STARTER_AVATAR_PROMPTS` strings to preserve existing contract tests.

## Ordered Implementation Steps

1. **Update `PROMPT_REFINEMENT_SYSTEM_PROMPT` in `src/llm/shader-prompt.js`**:
   - Reinforce aiming for compound 2D/3D SDFs that reflect the user's request.
   - Add the scoped non-revolving mask rule **only** for requests representing the head of an animal or mammal (keep front-facing in the same direction as the user so it acts as a mask).
   - Add the guidance-only rule for starter examples (do not copy or merge into the brief unless the user's prompt matches an example exactly) while keeping `"Here are some examples of what we want you to generate:"` and all `STARTER_AVATAR_PROMPTS` entries intact.
   - Verify no excluded Stage 2 terms appear and total length stays `< 2500`.
2. **Update `SHADER_SYSTEM_PROMPT` in `src/llm/shader-prompt.js`**:
   - Add the guidance-only code/examples rule (do not copy provided code verbatim or paint two layers of objects unless it matches the user's prompt exactly, in which case use it directly).
   - Reinforce aiming where possible to build 2D/3D SDFs that reflect the user's request as a single coherent foreground layer.
   - Add the scoped rule that **only** when the user requests the **head of an animal or mammal**, the shader must not revolve/rotate (ignoring `u_angles.x` yaw auto-drift) and must always face in the same direction as the user so the SDFs act as a mask.
   - Clarify in the `Orbit, auto-drift & timing` bullet that `u_angles.x` auto-drift applies normally except for animal/mammal head masks, while preserving every existing contract token.
   - Verify total length stays `< 6800` and single-occurrence invariants hold.
3. **Update `buildGenerationMessages` and `buildRepairMessages` in `src/llm/shader-prompt.js`**:
   - Reinforce in `buildGenerationMessages` that the shader paints a single coherent foreground layer (2D/3D SDFs matching the user's subject) without copying/stacking extra example layers.
   - Reinforce in `buildRepairMessages` that repairs preserve front-facing non-revolving mask orientation when the avatar is an animal/mammal head mask alongside existing constraints.
4. **Sync extension bundle and run static checks**:
   - Run `./build-extension.sh extension` to update `extension/lib/llm/shader-prompt.js`.
   - Run `deno check src/llm/shader-prompt.js`, `deno lint src/llm/shader-prompt.js tests/shader-prompt.test.js`, and `deno fmt --check src/llm/shader-prompt.js tests/shader-prompt.test.js`.
5. **Update unit tests in `tests/shader-prompt.test.js`**:
   - Add deterministic assertions for all new Stage 1, Stage 2, generation, and repair prompt behaviors and budgets.
   - Per Luke's Coding Harness, do **not** run unit tests automatically; report the updated test file(s) and commands for Luke to run manually.

## Files & Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `src/llm/shader-prompt.js` | Edit | Add guidance-only code/examples rule (with exact-match exception), general 2D/3D SDF shape direction, and animal/mammal head-only non-revolving front-facing mask rule across Stage 1, Stage 2, generation, and repair prompts |
| `extension/lib/llm/shader-prompt.js` | Rebuild | Synced extension copy generated by `./build-extension.sh extension` |
| `tests/shader-prompt.test.js` | Edit | Add deterministic unit tests for guidance-only code/example rules, single-layer anti-duplication, 2D/3D SDF shape direction, animal/mammal head-only non-revolving mask rule, and prompt length/exclusion budgets |

## Verification

### Static Checks (during implementation)

```bash
./build-extension.sh extension
deno check src/llm/shader-prompt.js
deno lint src/llm/shader-prompt.js tests/shader-prompt.test.js
deno fmt --check src/llm/shader-prompt.js tests/shader-prompt.test.js
```

### Automated Unit Tests (run manually by Luke)

```bash
./test.sh --check tests/shader-prompt.test.js tests/extension-package.test.js tests/src-jsdoc-contract.test.js
```

Full suite:

```bash
./test.sh --check
```

### Manual Browser / Visual Checks

1. **Non-example custom prompt** (e.g., `"glowing origami crane"` or `"neon electric guitar"`): confirm the generated shader builds recognizable 2D/3D SDFs in **one** crisp foreground layer matching only the user's prompt, with no leftover/duplicated objects or stray example motifs painted as a second layer.
2. **Exact-match starter prompt** (e.g., clicking `"Neon Fox"`): confirm the generated shader faithfully renders the requested neon fox mask cleanly as a single foreground layer without duplicating elements.
3. **Animal / mammal head mask prompts** (e.g., `"cyberpunk cat head mask"`, `"wolf head with glowing snout and eyes"`, `"red panda face"`): confirm the head is built from recognizable 2D/3D SDF shapes, **does not revolve or orbit away during idle auto-drift**, and stays front-facing in the same direction as the user so it acts as a mask (both with Camera OFF and Camera ON + Privacy Blur OFF across `u_cameraOpacity` `0.0` to `1.0`).
4. **Non-head avatars** (e.g., `"floating obsidian crystal prism"` or `"bioluminescent deep-sea jellyfish"`): confirm 2D/3D SDF construction and standard auto-drift / orbiting continue to work freely without any revolving restriction.
