# Optional prompt refinement toggle and Detailed default prompt mode: TDD plan

Companion to [prompt-refinement-option-and-detailed-default.plan.md](./prompt-refinement-option-and-detailed-default.plan.md).

## Tests to write first (red), then implement (green)

### 1. Prompt defaults & message builders in `tests/shader-prompt.test.js`

- **Constants & sanitizer (`GENERATION_PROMPT_MODES`, `DEFAULT_GENERATION_PROMPT_MODE`, `sanitizeGenerationPromptMode`):**
  - Happy: `DEFAULT_GENERATION_PROMPT_MODE === "detailed"`; `GENERATION_PROMPT_MODES` remains frozen `["basic", "detailed"]`.
  - Happy: `sanitizeGenerationPromptMode("detailed")` returns `"detailed"` and `sanitizeGenerationPromptMode("basic")` returns `"basic"`.
  - Sad: invalid or missing values (`""`, `"verbose"`, `"BASIC"`, `" detailed "`, `null`, `undefined`, `123`, `{}`) fall back to `"detailed"`.
- **`buildGenerationMessages(description, refinedDescription, options)`:**
  - Happy (default): calling `buildGenerationMessages(desc)` or `buildGenerationMessages(desc, brief)` uses `SHADER_SYSTEM_PROMPT` (`"detailed"`).
  - Happy (explicit `"basic"`): `buildGenerationMessages(desc, brief, { promptMode: "basic" }).system === BASIC_SHADER_SYSTEM_PROMPT`.
  - Happy (skipped refinement): `buildGenerationMessages(desc, "")` emits `"Generate the avatar shader:"` and omits `<refined_prompt>` in both `"detailed"` and `"basic"` modes.
  - Sad (malformed options): `options` as `null`, `undefined`, `{}`, `{ promptMode: "unknown" }`, or `{ promptMode: 42 }` fall back to `SHADER_SYSTEM_PROMPT`.
- **`buildRepairMessages`:**
  - Happy (default): `buildRepairMessages({ description, brokenGlsl, compilerError })` defaults to `SHADER_SYSTEM_PROMPT` (`"detailed"`).
  - Happy (explicit `"basic"`): selects `BASIC_SHADER_SYSTEM_PROMPT` when `promptMode: "basic"`.
  - Happy (empty `refinedDescription`): cleanly omits `<refined_prompt>` when refinement was skipped during generation.

### 2. LLM client routing in `tests/shader-llm-client.test.js`

- Happy (default): `generateShader` with omitted `promptMode` and omitted `skipRefinement` runs Stage 1 (`PROMPT_REFINEMENT_SYSTEM_PROMPT`) followed by Stage 2 (`SHADER_SYSTEM_PROMPT`).
- Happy (`skipRefinement: true`, default `"detailed"`): makes exactly 1 HTTP request, never invokes Stage 1 or `onStageChange("refining")`, calls `onStageChange("generating")`, sends `SHADER_SYSTEM_PROMPT`, omits `<refined_prompt>` from the user prompt, and returns `refinedPrompt: ""`.
- Happy (`skipRefinement: true`, `promptMode: "basic"`): makes exactly 1 HTTP request using `BASIC_SHADER_SYSTEM_PROMPT` with no `<refined_prompt>`.
- Happy (Stage 3 repair defaults to `"detailed"`): `generateShader` with `repairContext` and omitted `promptMode` sends `SHADER_SYSTEM_PROMPT`, and respects explicit `promptMode: "basic"`.
- Sad (malformed `promptMode` / `skipRefinement`): invalid `promptMode` (`"invalid"`, `null`) falls back to `SHADER_SYSTEM_PROMPT`; non-boolean `skipRefinement` (e.g. `"false"`, `1`, `null`) does not accidentally skip Stage 1 refinement.

### 3. Settings persistence & portable profile in `tests/avatar-settings.test.js`

- Happy: `DEFAULT_AVATAR_SETTINGS.custom.promptMode === "detailed"` and `DEFAULT_AVATAR_SETTINGS.custom.refinePrompt === true`.
- Happy: `sanitizeAvatarSettings` preserves `custom.promptMode` (`"basic"` / `"detailed"`) and `custom.refinePrompt` (`true` / `false`).
- Sad: missing, null, string (`"false"`), numeric (`0`), or unknown `custom.promptMode` / `custom.refinePrompt` sanitize to `"detailed"` and `true`.
- Happy: `mergeAvatarSettings` patches `custom.refinePrompt` and `custom.promptMode` independently without clobbering other `custom` fields (`prompt`, `title`, `audioReactive`, `cameraEnabled`).
- Happy: `serializeAvatarSettings` and `parseAvatarSettings` round-trip `custom.promptMode` (`"basic"` and `"detailed"`) and `custom.refinePrompt` (`true` and `false`), and legacy JSON profiles omitting both fields parse cleanly with `promptMode: "detailed"` and `refinePrompt: true`.

### 4. Shared runner & panel UI in `tests/custom-shader-panel.test.js`

- **`createDirectLlmRunner`:**
  - Happy: `runner.generate({ prompt })` defaults to `promptMode: "detailed"` and `skipRefinement: false` on `generateShaderFn`.
  - Happy: `runner.generate({ prompt, promptMode: "basic", refinePrompt: false })` forwards `promptMode: "basic"` and `skipRefinement: true` to `generateShaderFn`.
  - Happy: when Stage 2 returns `INVALID_GLSL` after `refinePrompt: false`, the automatic repair retry forwards `promptMode` and `refinedPrompt: ""` with `repairContext`.
  - Sad: non-boolean `refinePrompt` (e.g. `undefined`, `null`, `"no"`) defaults to `skipRefinement: false`.
- **`createCustomShaderPanel`:**
  - Happy: defaults to `getPromptMode() === "detailed"` and `getRefinePrompt() === true`, syncing `promptModeEl.value` and `refinePromptEl.checked`.
  - Happy: respects `initialPromptMode: "basic"` and `initialRefinePrompt: false`, and exposes `getRefinePrompt()` / `setRefinePrompt(next)`.
  - Happy: dispatching `"change"` on `refinePromptEl` updates `getRefinePrompt()` and invokes `onRefinePromptChange(enabled)`.
  - Happy: clicking `generateBtn` snapshots `refinePromptEl.checked` and forwards `{ requestId, prompt, promptMode, refinePrompt }` to `requestGenerate`.
  - Edge (no `"Refining..."` flash): clicking `generateBtn` with `refinePrompt === false` sets immediate `genState.status` to `"generating"` (button text `"Generating..."`, status `"Generating GLSL shader via LLM..."`), whereas `refinePrompt === true` sets immediate status to `"refining"`.
  - Edge (busy lock): `refinePromptEl.disabled` is `true` during `refining` / `sleeping` / `generating` / `repairing` and returns to `false` when `idle` / `error` / cancelled.
  - Sad: `setRefinePrompt(/** @type {any} */ ("invalid"))` defaults to `true`; `setPromptMode("bogus")` sanitizes to `"detailed"`; omitting `refinePromptEl` works without throwing.

### 5. Extension popup controller in `tests/popup-controller.test.js`

- Happy: `init()` hydrates `#custom-prompt-mode` (default `"detailed"`) and `#custom-refine-prompt` (default `true`, or stored `false`) from `AvatarSettings.custom`.
- Happy: toggling `#custom-refine-prompt` persists `custom.refinePrompt` via `saveStoredAvatarSettings`.
- Happy: clicking `#custom-generate-btn` includes `promptMode` and `refinePrompt` in the `GENERATE_CUSTOM_SHADER` runtime message.
- Happy: external `storage.onChanged` updates and Reset Defaults keep both `#custom-prompt-mode` (resets to `"detailed"`) and `#custom-refine-prompt` (resets to `true`) in sync.

### 6. Extension background worker in `tests/firefox-extension.test.js`

- Happy: `GENERATE_CUSTOM_SHADER` with `refinePrompt: true` (or default) runs Stage 1 + Stage 2 with `SHADER_SYSTEM_PROMPT` (default `"detailed"`), persisting initial `"refining"` state.
- Happy: `GENERATE_CUSTOM_SHADER` with `refinePrompt: false` skips Stage 1 completely (1 LLM fetch call), persists initial `"generating"` state (never `"refining"`), omits `<refined_prompt>`, and uses the resolved `promptMode` (`"detailed"` default or `"basic"`).
- Happy (storage fallback): `GENERATE_CUSTOM_SHADER` omitting `promptMode` and/or `refinePrompt` reads stored `AvatarSettings.custom` (testing stored `refinePrompt: false` and `promptMode: "basic"` as well as default `"detailed"` + `true`).
- Happy (repair after skipped refinement): automatic `INVALID_GLSL` repair retry inside `GENERATE_CUSTOM_SHADER` when `refinePrompt: false` sends `refinedPrompt: ""` and preserves `promptMode`.

### 7. Contract, accessibility, packaging, docs & JSDoc tests

- **`tests/accessibility.test.js`:** assert `index.html` has `<option value="detailed" selected>Detailed (Guided)</option>` and `<option value="basic">Basic (Creative)</option>`, plus `<input id="custom-refine-prompt" type="checkbox" checked />` paired with `<label for="custom-refine-prompt">Refine Prompt</label>`.
- **`tests/extension-package.test.js`:** assert `extension/popup.html` has `<option value="detailed" selected>Detailed (Guided)</option>` and `<option value="basic">Basic (Creative)</option>`, plus `<input id="custom-refine-prompt" type="checkbox" checked />` paired with `<label for="custom-refine-prompt">Refine Prompt</label>`, and still verifies `extension/page-bridge.js` does not bundle LLM prompts.
- **`tests/shader-contract.test.js`:** assert `index.html` binds `refinePromptEl: document.getElementById("custom-refine-prompt")`, initializes `customMeta` with `promptMode: "detailed"` and `refinePrompt: true`, forwards `refinePrompt` to `llmRunner.generate`, includes `refinePrompt` in `buildEngineSettings`, restores `refinePrompt` in `applyImportedSettings`, and calls `customPanel?.setRefinePrompt(next.custom.refinePrompt)`.
- **`tests/docs-search.test.js`:** assert `docs.html` `#custom-ai` documents `Detailed (Guided)` as default and documents the `Refine Prompt` option (plus search keywords like `"refine"` / `"refinement"`).
- **`tests/src-jsdoc-contract.test.js`:** confirm all updated JSDoc typedefs and exports across `src/` continue to pass audit.

## Implementation order

1. Add/update the tests in sections 1–7 (red against current code).
2. Update `src/llm/shader-prompt.js` (`DEFAULT_GENERATION_PROMPT_MODE = "detailed"`).
3. Update `src/llm/shader-llm-client.js` (strict `skipRefinement === true` guard in `generateShader`).
4. Update `src/avatar-settings.js` (`custom.promptMode: "detailed"`, `custom.refinePrompt: true`, typedef, and boolean sanitization).
5. Update `src/custom-shader-panel.js` (`createDirectLlmRunner` + `createCustomShaderPanel` `refinePromptEl` binding, forwarding, busy lock, and `"generating"` initial status when refinement is off).
6. Update `extension/popup.html`, `src/extension/popup-controller.js`, and `extension/background.js`.
7. Update `index.html` (`detailed` default option, `#custom-refine-prompt` checkbox, `customMeta`, `customPanel`, `buildEngineSettings`, and `applyImportedSettings`).
8. Update documentation (`SHADER_PROMPT.md`, `docs.html`, `README.md`, `PRODUCT_VISION.md`).
9. Run `./build.sh` so `extension/lib/*` and `extension/page-bridge.js` stay synced with `src/`, and run `./format.sh --check`.
10. Tell Luke which test files were updated so he can run `./test.sh` manually (per repo rules, the agent does not run tests).
