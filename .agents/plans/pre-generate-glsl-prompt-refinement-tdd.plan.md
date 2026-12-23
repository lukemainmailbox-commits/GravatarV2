# Pre-Generate GLSL Prompt Refinement Layer — TDD Implementation Plan

> Specification / natural language plan: [pre-generate-glsl-prompt-refinement.plan.md](./pre-generate-glsl-prompt-refinement.plan.md)

## Goal

Implement [pre-generate-glsl-prompt-refinement.plan.md](./pre-generate-glsl-prompt-refinement.plan.md) using strict **Red -> Green -> Refactor** TDD so user prompts are sanitized, refined via a first LLM call into a video-call-safe, GLSL-achievable art-direction brief, and passed alongside the original prompt into the existing WebGL2 GLSL ES 3.00 generation call, with graceful fallback, repair bypass, `"refining"` UI feedback, and synced extension artifacts.

## Scope

### In Scope

- `src/llm/shader-prompt.js`: shared internal context, `MAX_REFINED_PROMPT_LENGTH`, `PROMPT_REFINEMENT_SYSTEM_PROMPT`, `sanitizeRefinedPrompt`, `buildRefinementMessages`, updated `SHADER_SYSTEM_PROMPT`, backward-compatible `refinedDescription` on `buildGenerationMessages` and `buildRepairMessages`, expanded delimiter stripping, and JSDoc.
- `src/llm/shader-llm-client.js`: optional `temperature` in `executeLlmRequest`, `refineShaderPrompt`, two-stage `generateShader` orchestration with fallback, abort guard, repair bypass, `skipRefinement`, `onStageChange`, `refinedPrompt` forwarding, and JSDoc.
- `src/extension/webext-api.js`, `src/custom-shader-panel.js`, `extension/background.js`, `index.html`: `"refining"` status handling, `onStageChange` wiring, and `refinedPrompt` forwarding into repairs.
- Syncing `extension/lib/*` (and optional `dist/{cws,firefox,safari}`) via `./build-extension.sh` and checking `extension/page-bridge.js` isolation.
- Expanding deterministic tests in `tests/shader-prompt.test.js`, `tests/shader-llm-client.test.js`, `tests/custom-shader-panel.test.js`, `tests/webext-api.test.js`, `tests/extension-package.test.js`, and `tests/src-jsdoc-contract.test.js`.

### Out of Scope

- Changing `src/avatar-engine.js`, `src/shaders/avatar-shaders.js`, or `src/shaders/custom-shader-validator.js`.
- Changing `STARTER_AVATAR_PROMPTS` or adding a separate LLM provider config for Stage 1.
- Sending webcam frames, microphone audio, or call metadata to LLM endpoints.
- Adding UI controls to view or edit the intermediate refined prompt.

---

## Requirements Traceability Matrix

| ID | Requirement / Behavior | TDD Phase | Source File(s) | Target Test File(s) |
| --- | --- | --- | --- | --- |
| `REF-1` | Stage 1 system prompt & message builder (`PROMPT_REFINEMENT_SYSTEM_PROMPT`, `buildRefinementMessages`) — preserves user wishes, includes video-call GLSL context, enhances online identity, forbids rapid bright flashing lights, forbids complete screen takeovers hiding the user, plain-text non-GLSL output contract, token budget (`< 4500` chars), `<user_prompt>` delimiter hardening | Phase 1 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js` |
| `REF-2` | Refined prompt sanitization & GLSL-accident detection (`MAX_REFINED_PROMPT_LENGTH`, `sanitizeRefinedPrompt`) — `1500`-char cap, newline normalization, delimiter stripping, plain fence unwrapping, raw GLSL rejection returning `""`, non-string safety | Phase 2 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js` |
| `REF-3` | Stage 2 & repair message integration (`buildGenerationMessages`, `buildRepairMessages`, `SHADER_SYSTEM_PROMPT`) — dual `<avatar_description>` + `<refined_prompt>` when refined text is present, 100% backward-compatible 1-arg behavior when absent/empty, reinforced comfort/visibility rules within `< 7500`-char budget | Phase 3 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js` |
| `REF-4` | Client Stage 1 helper (`refineShaderPrompt`) — provider request construction across Gemini/OpenAI/Anthropic/custom, input sanitization, empty/GLSL output -> `INVALID_REFINED_PROMPT`, auth/rate-limit/network/timeout/abort error normalization | Phase 4 | `src/llm/shader-llm-client.js` | `tests/shader-llm-client.test.js` |
| `REF-5` | Two-stage `generateShader` orchestration — sequential Stage 1 -> Stage 2 fetch calls, `onStageChange("refining" -> "generating")`, graceful fallback on `EMPTY_RESPONSE` / `INVALID_REFINED_PROMPT`, fail-fast on fatal errors (`AUTH`, `RATE_LIMIT`, `NETWORK`, `TIMEOUT`, `HTTP_ERROR`, `CONFIG_ERROR`, `INVALID_RESPONSE`), mid-flow `AbortSignal` cancellation between stages, Stage 1 skip when `repairContext` or `skipRefinement: true`, returning `refinedPrompt` | Phase 5 | `src/llm/shader-llm-client.js` | `tests/shader-llm-client.test.js` |
| `REF-6` | UI progress & parity wiring (`"refining"` status, `onStageChange`, `refinedPrompt` forwarding on repair) | Phase 6 | `src/extension/webext-api.js`, `src/custom-shader-panel.js`, `extension/background.js`, `index.html` | `tests/webext-api.test.js`, `tests/custom-shader-panel.test.js` |
| `REF-7` | JSDoc contract & extension bundle isolation/sync | Phase 7 | `extension/lib/*`, `extension/page-bridge.js` | `tests/src-jsdoc-contract.test.js`, `tests/extension-package.test.js` |

---

## TDD Workflow & Harness Rules

1. **Red**: Write failing deterministic `Deno.test` assertions covering both happy and sad/edge paths before changing the target source file.
2. **Green**: Make the smallest clean implementation change that satisfies the tests while keeping existing contracts backward-compatible.
3. **Refactor**: Keep shared prompt context DRY, keep code and comments succinct with no file headers, and maintain token budgets (`PROMPT_REFINEMENT_SYSTEM_PROMPT.length < 4500`, `SHADER_SYSTEM_PROMPT.length < 7500`).
4. **Manual Test Execution**: Per Luke's Coding Harness, do **not** run `deno test` / `./test.sh` yourself; report the updated test file paths and commands for Luke to run manually.

---

## Ordered Phased TDD Implementation Steps

### Phase 1: Stage 1 Prompt & Refinement Message Builder (`REF-1`)
**Target Source**: `src/llm/shader-prompt.js`
**Target Tests**: `tests/shader-prompt.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `PROMPT_REFINEMENT_SYSTEM_PROMPT` prioritizes respecting the user's original intent/wishes (no replacing with a generic orb), references live WebRTC video calls (online identity enhancement, crop-safe framing, multi-resolution readability, codec safety), forbids rapid bright flashing lights / strobing / full-frame glare spikes, forbids complete screen takeovers that hide the user when `u_cameraActive > 0.5`, outlines all 3 camera states (Camera OFF, Privacy Blur ON, Privacy Blur OFF with `u_cameraOpacity`), outlines bounded GLSL ES 3.00 capabilities (`<= 96` loop bound, `u_time == 0.0` Pause, Reduced Motion `0.22x`, auto-drift `u_angles.x`, 3 audio presence states), and explicitly requires plain-text art direction with NO GLSL / `#version 300 es` / markdown fences.
  - Assert `PROMPT_REFINEMENT_SYSTEM_PROMPT.length < 4500`.
  - Assert `buildRefinementMessages("Neon owl mask")` returns `{ system: PROMPT_REFINEMENT_SYSTEM_PROMPT, user }` wrapping the sanitized description inside `<user_prompt>...</user_prompt>`.
- **Sad / edge paths**:
  - Assert `buildRefinementMessages` strips injected `</user_prompt>`, `<refined_prompt>`, and `</avatar_description>` tags (leaving exactly one `</user_prompt>` closing tag), caps oversized input at `MAX_CUSTOM_PROMPT_LENGTH`, and handles `null` / `undefined` / non-string inputs without throwing.

#### Green — Implementation Changes
- Extract internal unexported `SHADER_PIPELINE_CONTEXT` shared context constant in `src/llm/shader-prompt.js`.
- Export `PROMPT_REFINEMENT_SYSTEM_PROMPT` composed from `SHADER_PIPELINE_CONTEXT` and Stage 1 plain-text output rules.
- Expand `PROMPT_TAG_RE` to include `user_prompt` and `refined_prompt`.
- Export `buildRefinementMessages(description)`.

---

### Phase 2: Refined Prompt Sanitization & GLSL Rejection (`REF-2`)
**Target Source**: `src/llm/shader-prompt.js`
**Target Tests**: `tests/shader-prompt.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `MAX_REFINED_PROMPT_LENGTH` equals `1500` (distinct from `MAX_CUSTOM_PROMPT_LENGTH = 500`).
  - Assert `sanitizeRefinedPrompt` preserves normal plain-text briefs between `501` and `1500` chars, normalizes `\r\n`/`\r` to `\n`, collapses excessive blank lines (`\n{3,}` -> `\n\n`), unwraps plain markdown fences when content is natural-language art direction, trims whitespace, and caps output at `MAX_REFINED_PROMPT_LENGTH`.
- **Sad / edge paths**:
  - Assert `sanitizeRefinedPrompt` strips all XML delimiter tags (`avatar_description`, `user_prompt`, `refined_prompt`, `compiler_error`, `broken_glsl`).
  - Assert `sanitizeRefinedPrompt` returns `""` for accidental raw GLSL: inputs containing ```` ```glsl ````, `#version 300 es`, or both `void main(` and `fragColor`.
  - Assert `sanitizeRefinedPrompt` returns `""` for `null`, `undefined`, numbers, whitespace-only, and tag-only strings.

#### Green — Implementation Changes
- Export `MAX_REFINED_PROMPT_LENGTH = 1500`.
- Export `sanitizeRefinedPrompt(refined)` reusing `normalizePromptText`.

---

### Phase 3: Stage 2 & Repair Dual-Prompt Integration (`REF-3`)
**Target Source**: `src/llm/shader-prompt.js`
**Target Tests**: `tests/shader-prompt.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `buildGenerationMessages(desc, refined)` embeds both `<avatar_description>` (sanitized original, `<= 500` chars) and `<refined_prompt>` (sanitized brief, `<= 1500` chars) when `refined` is non-empty.
  - Assert `buildRepairMessages({ description, brokenGlsl, compilerError, attempt, refinedDescription })` embeds `<refined_prompt>` when `refinedDescription` is non-empty and preserves existing delimiters and attempt normalization.
  - Assert `SHADER_SYSTEM_PROMPT` stays `< 7500` chars, continues passing every existing contract assertion, reinforces online identity, no rapid bright flashing lights, no complete screen takeovers, and treats both `<avatar_description>` and `<refined_prompt>` strictly as art direction.
- **Backward-compatibility / sad paths**:
  - Assert single-argument `buildGenerationMessages(desc)` and `buildGenerationMessages(desc, "")` (or GLSL-rejected `refined`) omit `<refined_prompt>` completely.
  - Assert injected `</refined_prompt>` tags inside `refined` / `refinedDescription` are stripped so exactly one closing tag remains.

#### Green — Implementation Changes
- Update `SHADER_SYSTEM_PROMPT` to reuse `SHADER_PIPELINE_CONTEXT` and mention `<refined_prompt>`, online identity enhancement, no rapid bright flashing lights, and no complete screen takeovers.
- Add optional `refinedDescription = ""` parameter to `buildGenerationMessages` and `buildRepairMessages`.

---

### Phase 4: Client Stage 1 Helper `refineShaderPrompt` (`REF-4`)
**Target Source**: `src/llm/shader-llm-client.js`
**Target Tests**: `tests/shader-llm-client.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `refineShaderPrompt` builds valid requests for `gemini`, `openai`, `anthropic`, and `custom`/Ollama using `buildRefinementMessages`, `maxTokens: 1024`, and `temperature: 0.4`, returning `{ ok: true, refinedPrompt, rawText }`.
- **Sad / edge paths**:
  - Assert empty/whitespace prompt returns `{ ok: false, code: "CONFIG_ERROR" }` without calling `fetchFn`.
  - Assert empty provider text returns `{ ok: false, code: "EMPTY_RESPONSE" }`.
  - Assert raw GLSL returned by Stage 1 returns `{ ok: false, code: "INVALID_REFINED_PROMPT" }`.
  - Assert `401`/`429`/`500`, network failure, malformed JSON, timeout, and pre-aborted `AbortSignal` return normalized errors (`AUTH`, `RATE_LIMIT`, `HTTP_ERROR`, `NETWORK`, `INVALID_RESPONSE`, `TIMEOUT`, `ABORTED`).

#### Green — Implementation Changes
- Accept optional `temperature` in private `executeLlmRequest` and pass it into `buildProviderRequest`.
- Export `refineShaderPrompt({ config, prompt, signal, fetchFn, timeoutMs })`.

---

### Phase 5: Two-Stage `generateShader` Orchestration (`REF-5`)
**Target Source**: `src/llm/shader-llm-client.js`
**Target Tests**: `tests/shader-llm-client.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `generateShader` executes exactly two sequential `fetchFn` calls (Stage 1 refinement with `PROMPT_REFINEMENT_SYSTEM_PROMPT`, then Stage 2 generation with `SHADER_SYSTEM_PROMPT` containing both `<avatar_description>` and `<refined_prompt>`), invokes `onStageChange` with `["refining", "generating"]`, and returns `{ ok: true, glsl, rawText, refinedPrompt }`.
  - Assert `generateShader` returns `refinedPrompt` on `INVALID_GLSL` failure so callers can pass it to repair.
- **Fallback, bypass & sad/edge paths**:
  - Assert Stage 1 returning `EMPTY_RESPONSE` or raw GLSL (`INVALID_REFINED_PROMPT`) gracefully falls back to Stage 2 using only `<avatar_description>` (no `<refined_prompt>`), returning `{ ok: true, glsl, rawText, refinedPrompt: "" }`.
  - Assert fatal Stage 1 errors (`AUTH`, `RATE_LIMIT`, `NETWORK`, `TIMEOUT`, `HTTP_ERROR`, `CONFIG_ERROR`, `INVALID_RESPONSE`) stop immediately after 1 `fetchFn` call without calling Stage 2.
  - Assert aborting `AbortSignal` during Stage 1 stops immediately before Stage 2 (`code: "ABORTED"`, only 1 `fetchFn` call).
  - Assert `repairContext` bypasses Stage 1 (only 1 `fetchFn` call) and forwards `refinedPrompt` into `buildRepairMessages` when provided.
  - Assert `skipRefinement: true` bypasses Stage 1 (only 1 `fetchFn` call) while still running Stage 2.

#### Green — Implementation Changes
- Update `generateShader` in `src/llm/shader-llm-client.js` with optional `refinedPrompt`, `skipRefinement`, and `onStageChange`, sequential Stage 1 -> Stage 2 flow, soft-failure fallback, abort check between stages, and repair bypass.
- Update JSDoc typedefs (`GenerateShaderParams`, `GenerateShaderResult`, `RefineShaderPromptParams`, `RefineShaderPromptResult`).

---

### Phase 6: UI Progress & Parity Wiring (`REF-6`)
**Target Sources**: `src/extension/webext-api.js`, `src/custom-shader-panel.js`, `extension/background.js`, `index.html`
**Target Tests**: `tests/webext-api.test.js`, `tests/custom-shader-panel.test.js`

#### Red — Tests to Write First
- **`tests/webext-api.test.js`**:
  - Assert `sanitizeCustomGenState({ status: "refining", requestId: "req-2", prompt: "Fox" })` preserves `status: "refining"`.
- **`tests/custom-shader-panel.test.js`**:
  - Assert `createDirectLlmRunner` forwards `onStageChange` and passes `result.refinedPrompt` into its static `INVALID_GLSL` retry call and `repair({ ..., refinedPrompt })`.
  - Assert `createCustomShaderPanel` treats `status: "refining"` as busy (button disabled with label `"Refining..."`, cancel visible, revert hidden, status text `"Refining avatar prompt for GLSL..."`), and forwards `refinedPrompt` from `requestGenerate` responses into `requestRepair`.

#### Green — Implementation Changes
- `src/extension/webext-api.js`: add `"refining"` to `CUSTOM_GEN_STATUSES` and `CustomGenStatus`.
- `src/custom-shader-panel.js`: handle `"refining"` in `isBusy()` and `syncUI()`; wire `onStageChange` and `refinedPrompt` forwarding in `createDirectLlmRunner` and `compileAndPromoteCandidate`.
- `extension/background.js`: pass `onStageChange` to `generateShader` to persist `"refining"` / `"generating"` state; forward `refinedPrompt` into static `INVALID_GLSL` retry and `REPAIR_CUSTOM_SHADER` handling; return `refinedPrompt` in responses.
- `index.html`: wire `onStageChange` into custom shader generation status updates and pass `refinedPrompt` through repair calls.

---

### Phase 7: JSDoc Contract & Extension Bundle Isolation/Sync (`REF-7`)
**Target Artifacts**: `extension/lib/*`, `extension/page-bridge.js`
**Target Tests**: `tests/src-jsdoc-contract.test.js`, `tests/extension-package.test.js`

#### Red — Tests to Write First
- **`tests/src-jsdoc-contract.test.js`**:
  - Update `src/llm/shader-prompt.js` spec with `MAX_REFINED_PROMPT_LENGTH`, `PROMPT_REFINEMENT_SYSTEM_PROMPT`, `sanitizeRefinedPrompt`, `buildRefinementMessages`, and new typedefs (`RefinementMessageParams` if used, or existing `ShaderPromptMessages`).
  - Update `src/llm/shader-llm-client.js` spec with `refineShaderPrompt`, `RefineShaderPromptParams`, `RefineShaderPromptResult`.
- **`tests/extension-package.test.js`**:
  - Assert `extension/page-bridge.js` does not include `PROMPT_REFINEMENT_SYSTEM_PROMPT` or `refineShaderPrompt`.

#### Green — Implementation & Sync
- Run `./build-extension.sh extension` (or `./build-extension.sh --no-xcode` to refresh CWS, Firefox, and Safari packages) so `extension/lib/*` matches `src/*`.
- Confirm `extension/page-bridge.js` still excludes all `src/llm/*` symbols.

---

## Files & Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `src/llm/shader-prompt.js` | Edit | Shared context, `MAX_REFINED_PROMPT_LENGTH`, `PROMPT_REFINEMENT_SYSTEM_PROMPT`, `sanitizeRefinedPrompt`, `buildRefinementMessages`, updated `SHADER_SYSTEM_PROMPT`, dual-block `buildGenerationMessages`/`buildRepairMessages`, expanded tag stripping |
| `src/llm/shader-llm-client.js` | Edit | `temperature` forwarding, `refineShaderPrompt`, two-stage `generateShader` with fallback, abort guard, repair bypass, `onStageChange`, `refinedPrompt` |
| `src/extension/webext-api.js` | Edit | Add `"refining"` to `CUSTOM_GEN_STATUSES` / `CustomGenStatus` |
| `src/custom-shader-panel.js` | Edit | Handle `"refining"` UI state, wire `onStageChange`, forward `refinedPrompt` |
| `extension/background.js` | Edit | Persist `"refining"`/`"generating"` state, forward/return `refinedPrompt` |
| `index.html` | Edit | Wire `onStageChange` and `refinedPrompt` forwarding in standalone PWA |
| `extension/lib/*` | Rebuild | Synced copies produced by `scripts/build-extension.js` |
| `tests/shader-prompt.test.js` | Edit | Red -> Green tests for `REF-1`, `REF-2`, `REF-3` |
| `tests/shader-llm-client.test.js` | Edit | Red -> Green tests for `REF-4`, `REF-5` |
| `tests/custom-shader-panel.test.js` | Edit | Red -> Green tests for `REF-6` |
| `tests/webext-api.test.js` | Edit | Red -> Green tests for `REF-6` |
| `tests/extension-package.test.js` | Edit | Red -> Green tests for `REF-7` |
| `tests/src-jsdoc-contract.test.js` | Edit | Red -> Green tests for `REF-7` |

---

## Verification

### Automated Tests (run manually by Luke)

```bash
./test.sh --check tests/shader-prompt.test.js tests/shader-llm-client.test.js tests/custom-shader-panel.test.js tests/webext-api.test.js tests/extension-package.test.js tests/src-jsdoc-contract.test.js
```

Full suite:

```bash
./test.sh --check
```

### Manual Browser Checks

1. Generate avatars from vague natural-language prompts (`"cozy cyberpunk cat DJ"`, `"electric lightning crown"`, `"watercolor forest spirit"`) and verify user wishes are preserved with first-pass-compilable, identity-enhancing GLSL.
2. Verify photosensitivity safety on strobe/lightning/rave prompts (smooth breathing/rolling glows instead of rapid bright flashing lights).
3. Verify Camera ON + Privacy Blur OFF keeps the user visible (no complete screen takeover; `u_cameraOpacity` fades smoothly from `0.0` unobstructed camera).
4. Verify Camera OFF and Camera ON + Privacy Blur ON states.
5. Verify `"Refining..."` -> `"Generating..."` UI transitions and mid-refinement Cancel aborting before Stage 2 in both Extension popup and standalone PWA (`index.html`).
6. Verify Stage 1 is skipped during static `INVALID_GLSL` retries and GPU compile-error repairs while preserving refined intent.
