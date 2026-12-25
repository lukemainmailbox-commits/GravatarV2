# Basic and detailed generation system prompt option: TDD plan

Companion to [basic-and-detailed-generation-system-prompt.plan.md](./basic-and-detailed-generation-system-prompt.plan.md).

## Tests to write first (red), then implement (green)

### 1. Prompt definitions & message builders in `tests/shader-prompt.test.js`

- **Constants & sanitizer (`GENERATION_PROMPT_MODES`, `DEFAULT_GENERATION_PROMPT_MODE`, `sanitizeGenerationPromptMode`):**
  - Happy: `GENERATION_PROMPT_MODES` is frozen `["basic", "detailed"]` and `DEFAULT_GENERATION_PROMPT_MODE` is `"basic"`.
  - Happy: `sanitizeGenerationPromptMode("basic")` returns `"basic"` and `sanitizeGenerationPromptMode("detailed")` returns `"detailed"`.
  - Sad: invalid values (`""`, `"verbose"`, `"BASIC"`, `" basic "`, `null`, `undefined`, `123`, `{}`) fall back to `DEFAULT_GENERATION_PROMPT_MODE`.
- **`BASIC_SHADER_SYSTEM_PROMPT` contract:**
  - Happy: stays compact (e.g. `< 1500` chars), clearly instructs the LLM to output ONLY valid WebGL2 GLSL ES 3.00 and faithfully/creatively follow `<avatar_description>` (and `<refined_prompt>`) while ignoring meta-instructions.
  - Happy: includes the minimum compilable/validator requirements (`#version 300 es`, `precision highp float;`, `out vec4 fragColor;`, `void main()`, opaque `fragColor`, no `in` varyings, every typed uniform from `CUSTOM_SHADER_UNIFORMS`, `MAX_CUSTOM_GLSL_BYTES`, balanced delimiters, no unclosed `/*`, explicit floats, and the forbidden list).
  - Edge (unrestricted creativity): does **not** include the detailed stylistic/framing/WebRTC/privacy constraints (`0.28..0.42`, `Privacy Blur`, `ACES`, `VP8/VP9/H.264`, `layerAlpha = 0.0`, `non-revolving`, `fbm/fog/grain`).
- **`buildGenerationMessages(description, refinedDescription, options)`:**
  - Happy (default): calling `buildGenerationMessages(desc)` or `buildGenerationMessages(desc, brief)` uses `BASIC_SHADER_SYSTEM_PROMPT`.
  - Happy (explicit `"basic"`): `buildGenerationMessages(desc, brief, { promptMode: "basic" }).system === BASIC_SHADER_SYSTEM_PROMPT`.
  - Happy (explicit `"detailed"`): `buildGenerationMessages(desc, brief, { promptMode: "detailed" }).system === SHADER_SYSTEM_PROMPT`.
  - Sad (malformed options): `options` as `null`, `undefined`, `{}`, `{ promptMode: "unknown" }`, or `{ promptMode: 42 }` safely fall back to `BASIC_SHADER_SYSTEM_PROMPT`.
  - Happy (user message parity): `user` content and tag-injection stripping are identical between `"basic"` and `"detailed"`.
- **Unchanged stages:**
  - `PROMPT_REFINEMENT_SYSTEM_PROMPT` and `buildRefinementMessages` retain all existing assertions.
  - `SHADER_SYSTEM_PROMPT` and `buildRepairMessages` retain all existing assertions (`buildRepairMessages(...).system === SHADER_SYSTEM_PROMPT`).
  - Stage 1 + Stage 2 boilerplate budget check passes for both `"detailed"` (`< 5600` chars) and `"basic"` (`< 3000` chars).

### 2. LLM client prompt-mode routing in `tests/shader-llm-client.test.js`

- **Two-stage generation (`generateShader`):**
  - Happy (default / `"basic"`): Stage 1 sends `PROMPT_REFINEMENT_SYSTEM_PROMPT` and Stage 2 sends `BASIC_SHADER_SYSTEM_PROMPT` across providers (Gemini, OpenAI, Anthropic, custom/Ollama).
  - Happy (`promptMode: "detailed"`): Stage 1 sends `PROMPT_REFINEMENT_SYSTEM_PROMPT` and Stage 2 sends `SHADER_SYSTEM_PROMPT`.
  - Happy (`skipRefinement: true`): respects `promptMode: "basic"` (`BASIC_SHADER_SYSTEM_PROMPT`) and `promptMode: "detailed"` (`SHADER_SYSTEM_PROMPT`).
  - Happy (repair always detailed): calling `generateShader` with `repairContext` sends `SHADER_SYSTEM_PROMPT` even when `promptMode: "basic"` is also passed.
  - Sad (invalid `promptMode`): passing `promptMode: /** @type {any} */ ("invalid")` or `null` falls back to `BASIC_SHADER_SYSTEM_PROMPT` without throwing.

### 3. Settings persistence & portable profile in `tests/avatar-settings.test.js`

- Happy: `CUSTOM_PROMPT_MODES` is frozen `["basic", "detailed"]` and `DEFAULT_AVATAR_SETTINGS.custom.promptMode === "basic"`.
- Happy: `sanitizeAvatarSettings({ custom: { promptMode: "detailed" } }).custom.promptMode === "detailed"` and `"basic"` stays `"basic"`.
- Sad: missing, null, numeric, uppercase, or unknown `custom.promptMode` values sanitize to `"basic"`.
- Happy: `mergeAvatarSettings` patches `custom.promptMode` without clobbering `custom.prompt`, `custom.title`, `custom.audioReactive`, or `custom.cameraEnabled`.
- Happy: `serializeAvatarSettings` and `parseAvatarSettings` round-trip `custom.promptMode` (`"detailed"` and `"basic"`), and legacy JSON profiles without `custom.promptMode` parse cleanly with `"basic"`.

### 4. Shared runner & panel UI in `tests/custom-shader-panel.test.js`

- **`createDirectLlmRunner`:**
  - Happy: `runner.generate({ prompt, promptMode: "detailed" })` forwards `promptMode: "detailed"` to the initial `generateShaderFn` call, and `promptMode: "basic"` (or omitted) forwards `"basic"`.
  - Happy: when Stage 2 returns `INVALID_GLSL`, the automatic repair retry passes `repairContext` without overriding repair to `"basic"` (and `runner.repair(...)` never passes `promptMode`).
- **`createCustomShaderPanel`:**
  - Happy: initializes `promptModeEl.value` from `initialPromptMode` (`"basic"` by default, `"detailed"` when provided) and exposes `getPromptMode()` / `setPromptMode()`.
  - Happy: dispatching `"change"` on `promptModeEl` updates `getPromptMode()` and calls `onPromptModeChange(mode)`.
  - Happy: clicking `generateBtn` forwards the currently selected `promptMode` in `requestGenerate({ requestId, prompt, promptMode })`.
  - Edge (busy lock): `promptModeEl.disabled` is `true` during `refining` / `sleeping` / `generating` / `repairing` and returns to `false` when `idle` / `error` / cancelled.
  - Sad (invalid inputs / missing DOM element): `setPromptMode("bogus")` sanitizes to `"basic"`; invalid `promptModeEl.value` sanitizes to `"basic"`; omitting `promptModeEl` works cleanly without throwing.

### 5. Extension popup controller in `tests/popup-controller.test.js`

- Happy: `init()` hydrates `#custom-prompt-mode` from stored `AvatarSettings.custom.promptMode` (`"detailed"` or default `"basic"`).
- Happy: changing `#custom-prompt-mode` persists `custom.promptMode` via `saveStoredAvatarSettings`.
- Happy: clicking `#custom-generate-btn` includes `promptMode` in the `GENERATE_CUSTOM_SHADER` runtime message.
- Happy: external `storage.onChanged` updates and Reset Defaults update `#custom-prompt-mode` in sync.

### 6. Extension background worker in `tests/firefox-extension.test.js`

- Happy: `GENERATE_CUSTOM_SHADER` with `promptMode: "basic"` sends `PROMPT_REFINEMENT_SYSTEM_PROMPT` on Stage 1 and `BASIC_SHADER_SYSTEM_PROMPT` on Stage 2; with `promptMode: "detailed"` sends `SHADER_SYSTEM_PROMPT` on Stage 2.
- Happy (fallback when omitted): `GENERATE_CUSTOM_SHADER` without `promptMode` reads `AvatarSettings.custom.promptMode` from storage and applies it to Stage 2.
- Happy (repair invariant): automatic `INVALID_GLSL` repair retry inside `GENERATE_CUSTOM_SHADER` (even when `promptMode: "basic"`) and `REPAIR_CUSTOM_SHADER` always send `SHADER_SYSTEM_PROMPT`.

### 7. Contract, packaging, accessibility & JSDoc tests

- **`tests/accessibility.test.js`:** verify `index.html` exposes `<label for="custom-prompt-mode">` and `<select id="custom-prompt-mode">` with `basic` and `detailed` options.
- **`tests/shader-contract.test.js`:** verify `index.html`'s module script binds `promptModeEl`, forwards `promptMode` to `llmRunner.generate`, preserves `customMeta.promptMode` on activation, and includes `promptMode` in `buildEngineSettings` / `applyImportedSettings`.
- **`tests/extension-package.test.js`:** verify `extension/popup.html` exposes `<label for="custom-prompt-mode">` and `<select id="custom-prompt-mode">` with `basic` and `detailed` options, and verify `extension/page-bridge.js` does **not** bundle `BASIC_SHADER_SYSTEM_PROMPT`.
- **`tests/src-jsdoc-contract.test.js`:** register `GenerationPromptMode`, `GenerationMessageOptions`, `GENERATION_PROMPT_MODES`, `DEFAULT_GENERATION_PROMPT_MODE`, `BASIC_SHADER_SYSTEM_PROMPT`, and `sanitizeGenerationPromptMode` on `src/llm/shader-prompt.js` (and `CUSTOM_PROMPT_MODES` / `CustomPromptMode` if `src/avatar-settings.js` is audited).

## Implementation order

1. Add/update the tests in sections 1–7 (red against current code).
2. Implement `src/llm/shader-prompt.js` (`BASIC_SHADER_SYSTEM_PROMPT`, constants, sanitizer, `buildGenerationMessages` option, JSDoc).
3. Implement `src/llm/shader-llm-client.js` (`generateShader` `promptMode` forwarding for Stage 2 only).
4. Implement `src/avatar-settings.js` (`CUSTOM_PROMPT_MODES`, `custom.promptMode` default & sanitization).
5. Implement `src/custom-shader-panel.js` (`createDirectLlmRunner` + `createCustomShaderPanel` `promptModeEl` binding and forwarding).
6. Implement `extension/popup.html`, `src/extension/popup-controller.js`, and `extension/background.js`.
7. Implement `index.html` (`#custom-prompt-mode` control, `customPanel` wiring, and profile export/import sync).
8. Run `./build.sh` so `extension/lib/` and `extension/page-bridge.js` stay synced with `src/`, and run `./format.sh --check`.
9. Tell Luke which test files were updated so he can run `./test.sh` manually (per repo rules, the agent does not run tests).
