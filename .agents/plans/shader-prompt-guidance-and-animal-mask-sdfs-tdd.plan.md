# Shader Prompt Guidance-Only Examples, 2D/3D SDF Shapes & Animal/Mammal Head Mask — TDD Implementation Plan

> Specification / natural language plan: [shader-prompt-guidance-and-animal-mask-sdfs.plan.md](./shader-prompt-guidance-and-animal-mask-sdfs.plan.md)

## Goal

Implement [shader-prompt-guidance-and-animal-mask-sdfs.plan.md](./shader-prompt-guidance-and-animal-mask-sdfs.plan.md) using strict **Red -> Green -> Refactor** TDD so `src/llm/shader-prompt.js` enforces guidance-only treatment of provided code/examples (preventing verbatim copying and double-layered objects unless matching the user's prompt exactly), aims to build 2D/3D SDFs that reflect the user's request, and restricts revolving/rotation **only** when the user requests the head of an animal or mammal so it remains front-facing and acts as a mask for the user.

## Scope

### In Scope

- `src/llm/shader-prompt.js`:
  - `PROMPT_REFINEMENT_SYSTEM_PROMPT`
  - `SHADER_SYSTEM_PROMPT`
  - `buildGenerationMessages`
  - `buildRepairMessages`
- `extension/lib/llm/shader-prompt.js` (rebuilt via `./build-extension.sh extension`).
- `tests/shader-prompt.test.js` (new deterministic tests covering happy paths, edge cases, exact-match exception, general 2D/3D SDF direction, animal/mammal head-only non-revolving mask rule, and regression budgets).

### Out of Scope

- `src/avatar-engine.js`, `src/llm/shader-llm-client.js`, `src/shaders/custom-shader-validator.js`, `STARTER_AVATAR_PROMPTS`, and UI files.
- Restricting rotation/orbiting for non-head avatars.
- Running unit tests automatically (Luke runs tests manually per Coding Harness).

---

## Requirements Traceability Matrix

| ID | Requirement / Behavior | TDD Phase | Source File(s) | Target Test File(s) |
| --- | --- | --- | --- | --- |
| `PGM-1` | Stage 1 guidance-only examples rule in `PROMPT_REFINEMENT_SYSTEM_PROMPT` — clarifies starter examples are guidance only and must not be copied/blended into unrelated prompts (preventing two competing subjects/layers), except when matching the user's prompt exactly; preserves header, all `STARTER_AVATAR_PROMPTS`, `< 2500` budget, and Stage 2 term exclusions | Phase 1 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js` |
| `PGM-2` | Stage 1 general 2D/3D SDF direction & animal/mammal head-only non-revolving mask rule in `PROMPT_REFINEMENT_SYSTEM_PROMPT` — aims for 2D/3D SDFs reflecting the user's request, and applies the non-revolving / front-facing mask constraint only when the user requests the head of an animal or mammal | Phase 1 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js` |
| `PGM-3` | Stage 2 guidance-only code/examples rule in `SHADER_SYSTEM_PROMPT` — states all provided code snippets/examples are for guidance only and must not be copied verbatim or stacked to paint two layers of objects, unless the provided code matches the user's prompt exactly, in which case use the provided code directly; preserves mandatory GLSL ES 3.00 / uniform / camera contracts and `< 6800` budget | Phase 2 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js` |
| `PGM-4` | Stage 2 general 2D/3D SDF shape goal & animal/mammal head-only non-revolving mask rule in `SHADER_SYSTEM_PROMPT` — aims where possible for 2D/3D SDFs reflecting the user's request, restricts revolving/rotation (ignoring `u_angles.x` yaw auto-drift) **only** when the user requests the head of an animal or mammal so it always faces the same direction as the user as a mask, and keeps `u_angles.x` auto-drift active for all other avatars while preserving all existing orbit/timing contract assertions | Phase 2 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js` |
| `PGM-5` | `buildGenerationMessages` and `buildRepairMessages` reinforcement — reinforces single foreground layer (2D/3D SDFs reflecting the user's subject) without duplicated/stacked example layers in generation messages and preserves front-facing non-revolving orientation specifically for animal/mammal head masks in repair messages, keeping delimiter hardening and backward compatibility intact | Phase 3 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js` |
| `PGM-6` | Extension bundle sync (`extension/lib/llm/shader-prompt.js`), static type/lint/format checks, and JSDoc contract preservation | Phase 4 | `extension/lib/llm/shader-prompt.js` | `tests/extension-package.test.js`, `tests/src-jsdoc-contract.test.js` |

---

## TDD Workflow & Harness Rules

1. **Red**: Write failing deterministic `Deno.test` assertions in `tests/shader-prompt.test.js` for each phase before editing `src/llm/shader-prompt.js`.
2. **Green**: Apply the smallest clean edit in `src/llm/shader-prompt.js` that satisfies the new tests without breaking any existing contract assertions.
3. **Refactor**: Keep prompt copy tight, non-redundant, and well inside length budgets (`< 2500` for Stage 1, `< 6800` for Stage 2); avoid file header comments and keep code/comments succinct.
4. **Manual Test Execution**: Per Luke's Coding Harness, do **not** run `deno test` or `./test.sh`; report all modified test files and exact commands for Luke to run manually.

---

## Ordered Phased TDD Implementation Steps

### Phase 1: Stage 1 Guidance-Only Examples, 2D/3D SDF Goal & Animal/Mammal Head-Only Mask Direction (`PGM-1`, `PGM-2`)

**Target Source**: `src/llm/shader-prompt.js` (`PROMPT_REFINEMENT_SYSTEM_PROMPT`)
**Target Tests**: `tests/shader-prompt.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `PROMPT_REFINEMENT_SYSTEM_PROMPT` explicitly states that provided examples are for **guidance only** and must **not** be copied or mixed into the refined brief unless the user's prompt matches an example **exactly**.
  - Assert `PROMPT_REFINEMENT_SYSTEM_PROMPT` directs aiming for **2D/3D SDFs** that reflect the user's request.
  - Assert `PROMPT_REFINEMENT_SYSTEM_PROMPT` applies the non-revolving / front-facing **mask** instruction specifically when the user requests the **head of an animal or mammal** (facing the same direction as the user, not revolving).
- **Sad / boundary / regression paths**:
  - Assert `"Here are some examples of what we want you to generate:"` and every `STARTER_AVATAR_PROMPTS` prompt remain present.
  - Assert `PROMPT_REFINEMENT_SYSTEM_PROMPT.length < 2500`.
  - Assert none of the excluded Stage 2 terms (`/WebRTC/i`, `/Privacy Blur/i`, `/u_cameraOpacity/i`, `/VP8\/VP9\/H\.264/i`, `/Reduced Motion/i`, `/complete screen takeover/i`) are introduced into `PROMPT_REFINEMENT_SYSTEM_PROMPT` or `buildRefinementMessages("Neon owl mask").user`.

#### Green — Implementation Changes
- Update `PROMPT_REFINEMENT_SYSTEM_PROMPT` to reinforce aiming for compound 2D/3D SDFs that reflect the user's request, and add a concise bullet applying the non-revolving / front-facing mask rule **only** when the user requests the head of an animal or mammal.
- Add a concise guidance-only qualification immediately tied to `"Here are some examples of what we want you to generate:"` stating that examples are guidance only and must not be copied/blended unless the user's prompt matches an example exactly.

---

### Phase 2: Stage 2 Guidance-Only Code Rule, 2D/3D SDF Shapes & Animal/Mammal Head-Only Mask Rule (`PGM-3`, `PGM-4`)

**Target Source**: `src/llm/shader-prompt.js` (`SHADER_SYSTEM_PROMPT`)
**Target Tests**: `tests/shader-prompt.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `SHADER_SYSTEM_PROMPT` states that all provided code/examples are for **guidance only**, must **not** be copied verbatim into the generated shader or stacked to paint **two layers** of objects, **unless** the provided code matches the user's prompt **exactly**, in which case use the provided code directly.
  - Assert `SHADER_SYSTEM_PROMPT` instructs aiming where possible to create **2D/3D SDFs** that reflect the user's request.
  - Assert `SHADER_SYSTEM_PROMPT` scopes the no-revolving / no-rotation restriction **only** to requests for the **head of an animal or mammal** (ignoring `u_angles.x` yaw auto-drift / avoiding spin and always facing the same direction as the user so the SDFs act as a **mask**).
  - Assert the orbit/auto-drift section keeps `u_angles.x` auto-drift active for general/non-head avatars while withholding it for animal/mammal head masks.
- **Sad / boundary / regression paths**:
  - Assert `SHADER_SYSTEM_PROMPT.length < 6800` (and `< 7500`).
  - Assert single-occurrence deduplication invariants still pass:
    - `(SHADER_SYSTEM_PROMPT.match(/0\.28\.\.0\.42/g) ?? []).length === 1`
    - `(SHADER_SYSTEM_PROMPT.match(/VP8\/VP9\/H\.264/g) ?? []).length === 1`
    - `(SHADER_SYSTEM_PROMPT.match(/complete screen takeover/gi) ?? []).length <= 1`
  - Assert all existing `SHADER_SYSTEM_PROMPT` contract tests (uniforms, `DEFAULT_CUSTOM_CAMERA`, `u_angles.x`, `sin(u_angles.x)`, camera states, audio envelope, temporal safety, forbidden tokens) remain passing.

#### Green — Implementation Changes
- Update `SHADER_SYSTEM_PROMPT` in `src/llm/shader-prompt.js`:
  - Add a concise guidance-only code/examples bullet preventing verbatim copying and two-layer object stacking, with the explicit exact-match exception (and clarifying mandatory GLSL ES 3.00 / uniform / camera contracts still apply).
  - Reinforce building 2D/3D SDFs reflecting the user's request where possible.
  - Add a concise rule scoped specifically to the **head of an animal or mammal**: do not revolve/rotate (ignore `u_angles.x` yaw auto-drift) and always face in the same direction as the user so the SDFs act as a mask.
  - Qualify the `Orbit, auto-drift & timing` bullet so `u_angles.x` auto-drift applies normally except for animal/mammal head masks, keeping every existing token intact.

---

### Phase 3: Generation & Repair Message Reinforcement (`PGM-5`)

**Target Source**: `src/llm/shader-prompt.js` (`buildGenerationMessages`, `buildRepairMessages`)
**Target Tests**: `tests/shader-prompt.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `buildGenerationMessages("Cyberpunk cat head mask").user` reinforces painting a single coherent foreground layer (2D/3D SDFs matching the user's subject) without copying or layering unrelated example objects.
  - Assert `buildRepairMessages(...)` preserves front-facing non-revolving mask orientation when repairing an animal/mammal head mask alongside existing preservation reminders (`auto-drift`, `framing`, `alpha = 1.0`, `u_cameraTex`, `u_cameraOpacity`).
- **Sad / edge paths**:
  - Assert single-argument `buildGenerationMessages(desc)`, empty `refinedDescription`, GLSL-rejected `refinedDescription`, tag-injection hardening (`</avatar_description>`, `</refined_prompt>`, `</compiler_error>`, `</broken_glsl>`), byte truncation, and invalid `attempt`/`null` inputs continue to behave identically.

#### Green — Implementation Changes
- Tighten the single-layer reminder in `buildGenerationMessages` to reinforce 2D/3D SDF shape fidelity and forbid stacking unrelated example layers.
- Add concise animal/mammal head mask orientation preservation wording to `buildRepairMessages`.

---

### Phase 4: Extension Sync, Static Checks & Contract Verification (`PGM-6`)

**Target Artifacts**: `extension/lib/llm/shader-prompt.js`
**Target Tests**: `tests/extension-package.test.js`, `tests/src-jsdoc-contract.test.js`

#### Verification Steps
1. Run `./build-extension.sh extension` so `extension/lib/llm/shader-prompt.js` matches `src/llm/shader-prompt.js` byte-for-byte.
2. Run static checks (no test execution):
   - `deno check src/llm/shader-prompt.js`
   - `deno lint src/llm/shader-prompt.js tests/shader-prompt.test.js`
   - `deno fmt --check src/llm/shader-prompt.js tests/shader-prompt.test.js`
3. Report modified test files (`tests/shader-prompt.test.js`) and exact test commands for Luke to run manually:

```bash
./test.sh --check tests/shader-prompt.test.js tests/extension-package.test.js tests/src-jsdoc-contract.test.js
```

Full suite:

```bash
./test.sh --check
```
