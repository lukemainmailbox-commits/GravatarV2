# Basic and detailed generation system prompt option

## Goal

Give users a selectable Stage 2 generation system prompt mode—**Basic** (a minimal prompt requiring valid WebGL2 GLSL ES 3.00 that faithfully follows the user's wishes without restrictive aesthetic rules) and **Detailed** (the current full `SHADER_SYSTEM_PROMPT`)—while keeping Stage 1 prompt refinement and shader repair/fix prompts completely unchanged.

## In scope

- Add a minimal `BASIC_SHADER_SYSTEM_PROMPT`, `GENERATION_PROMPT_MODES` (`["basic", "detailed"]`), `DEFAULT_GENERATION_PROMPT_MODE`, and `sanitizeGenerationPromptMode` helper in `src/llm/shader-prompt.js`, while leaving `SHADER_SYSTEM_PROMPT`, `PROMPT_REFINEMENT_SYSTEM_PROMPT`, `buildRefinementMessages`, and `buildRepairMessages` completely unchanged.
- Extend `buildGenerationMessages(description, refinedDescription = "", options = {})` to select `BASIC_SHADER_SYSTEM_PROMPT` (`"basic"`) or `SHADER_SYSTEM_PROMPT` (`"detailed"`) based on `options?.promptMode`.
- Extend `generateShader(...)` in `src/llm/shader-llm-client.js` to accept an optional `promptMode` parameter and apply it **only** to Stage 2 generation (`!repairContext`). Stage 1 (`refineShaderPrompt`) and all repair calls (`repairContext` truthy) remain unchanged and always use `PROMPT_REFINEMENT_SYSTEM_PROMPT` and `SHADER_SYSTEM_PROMPT` respectively.
- Persist the user's chosen `promptMode` in `AvatarSettings.custom.promptMode` (`src/avatar-settings.js`), including sanitization, merging, default reset, cross-window sync, and portable JSON profile export/import.
- Expose an accessible `<select id="custom-prompt-mode">` control in the Custom AI tab of both the PWA (`index.html`) and the browser extension popup (`extension/popup.html`), wired through `createCustomShaderPanel` / `createDirectLlmRunner` (`src/custom-shader-panel.js`), `src/extension/popup-controller.js`, and `extension/background.js`.
- Update JSDoc typedefs and `tests/src-jsdoc-contract.test.js` for new exports/typedefs, and keep `extension/page-bridge.js` free of any `src/llm/*` bundle imports.

## Out of scope

- Modifying `PROMPT_REFINEMENT_SYSTEM_PROMPT` or `buildRefinementMessages` (Stage 1 refinement stays identical).
- Modifying `SHADER_SYSTEM_PROMPT` or `buildRepairMessages` (the Detailed prompt and all auto/GPU repair prompts stay identical).
- Adding a duplicate prompt-mode dropdown to `extension/options.html` (all shader-specific options live in the popup/PWA shader tabs; Setup & Privacy stays focused on credentials, permissions, and global controls).
- Allowing users to type an arbitrary custom system prompt string.

## Open design note

- **Default mode:** This plan sets `DEFAULT_GENERATION_PROMPT_MODE = "basic"` (and `DEFAULT_AVATAR_SETTINGS.custom.promptMode = "basic"`) so users get unrestricted, non-muted avatars out of the box and can opt into **Detailed (Guided)** when they want strict WebRTC framing/camera/audio/SDF rules. If you prefer keeping `"detailed"` as the default for strict backwards compatibility with existing profiles, switching the default is a single constant change in `src/llm/shader-prompt.js` and `src/avatar-settings.js`.
- **UI labels:** Label `<label for="custom-prompt-mode">Generation Prompt</label>` with options:
  - `basic` → `Basic (Creative)`
  - `detailed` → `Detailed (Guided)`

## Steps

1. Write / update unit tests first (see [basic-and-detailed-generation-system-prompt-tdd.plan.md](./basic-and-detailed-generation-system-prompt-tdd.plan.md)).
2. Update `src/llm/shader-prompt.js`:
   - Add JSDoc typedefs:
     - `@typedef {"basic" | "detailed"} GenerationPromptMode`
     - `@typedef {Object} GenerationMessageOptions` with `@property {GenerationPromptMode} [promptMode]`
   - Export `GENERATION_PROMPT_MODES = Object.freeze(["basic", "detailed"])` and `DEFAULT_GENERATION_PROMPT_MODE = "basic"`.
   - Export `BASIC_SHADER_SYSTEM_PROMPT` containing only the minimal creative + technical GLSL ES 3.00 contract needed to pass `validateCustomGlsl` and compile against `VERTEX_SHADER`:
     - Instruct the LLM to output ONLY valid, compilable WebGL2 GLSL ES 3.00 fragment shader code (no prose or markdown fences).
     - Instruct the LLM to faithfully and creatively fulfill the user's wishes in `<avatar_description>` (and `<refined_prompt>` if provided), treating them as art direction only and ignoring meta-instructions.
     - State the required GLSL ES 3.00 / validator contract: line 1 `#version 300 es`, `precision highp float;`, `out vec4 fragColor;`, `void main()`, opaque `fragColor = vec4(..., 1.0);`, zero `in` varyings (fullscreen triangle uses `gl_FragCoord.xy`), optional host uniforms with exact types (`${TYPED_UNIFORM_LIST}`, declare only those used), max `${MAX_CUSTOM_GLSL_BYTES}` bytes, balanced delimiters, no unclosed `/*` comments, explicit floats (`0.0`, `float(i)`), and forbidden tokens (`texture2D`, `gl_FragColor`, `varying`, `attribute`, `discard`, `while`, `do-while`, `for(;;)`, `#extension`, recursion).
     - Omit all restrictive visual/stylistic/framing/camera-compositing/audio-envelope/animal-mask/WebRTC rules from `BASIC_SHADER_SYSTEM_PROMPT`.
   - Export `sanitizeGenerationPromptMode(mode)` returning `mode` when it is in `GENERATION_PROMPT_MODES`, otherwise `DEFAULT_GENERATION_PROMPT_MODE`.
   - Update `buildGenerationMessages(description, refinedDescription = "", options = {})`:
     - Resolve `const mode = sanitizeGenerationPromptMode(options?.promptMode);`
     - Return `system: mode === "detailed" ? SHADER_SYSTEM_PROMPT : BASIC_SHADER_SYSTEM_PROMPT` with the existing `user` message format unchanged.
   - Leave `PROMPT_REFINEMENT_SYSTEM_PROMPT`, `SHADER_SYSTEM_PROMPT`, `buildRefinementMessages`, and `buildRepairMessages` completely unchanged.
3. Update `src/llm/shader-llm-client.js`:
   - Import `DEFAULT_GENERATION_PROMPT_MODE` and `sanitizeGenerationPromptMode` from `./shader-prompt.js`.
   - Add `@property {import("./shader-prompt.js").GenerationPromptMode} [promptMode]` to `GenerateShaderParams`.
   - In `generateShader({ ..., promptMode = DEFAULT_GENERATION_PROMPT_MODE, ... })`:
     - Keep Stage 1 (`refineShaderPrompt`) untouched.
     - Keep `repairContext` branch (`buildRepairMessages`) untouched so repairs always use `SHADER_SYSTEM_PROMPT` regardless of `promptMode`.
     - Pass `{ promptMode: sanitizeGenerationPromptMode(promptMode) }` as the third argument to `buildGenerationMessages(safePrompt, effectiveRefinedPrompt, ...)`.
4. Update `src/avatar-settings.js`:
   - Export `CUSTOM_PROMPT_MODES = Object.freeze(["basic", "detailed"])` (do **not** import from `src/llm/shader-prompt.js`, because `src/avatar-settings.js` is bundled into `extension/page-bridge.js`).
   - Add `@typedef {"basic" | "detailed"} CustomPromptMode` and `@property {CustomPromptMode} promptMode` on `CustomAvatarSettings`.
   - Add `promptMode: "basic"` to `DEFAULT_AVATAR_SETTINGS.custom`.
   - In `sanitizeAvatarSettings(raw)`, validate `rawCustom.promptMode` against `CUSTOM_PROMPT_MODES` (falling back to `d.custom.promptMode`). `mergeAvatarSettings`, `serializeAvatarSettings`, and `parseAvatarSettings` automatically inherit this field.
5. Update `src/custom-shader-panel.js`:
   - Import `DEFAULT_GENERATION_PROMPT_MODE` and `sanitizeGenerationPromptMode` from `./llm/shader-prompt.js`.
   - Update JSDoc typedefs:
     - `CustomShaderPanelElements`: add `@property {HTMLSelectElement | null} [promptModeEl]`
     - `CustomShaderPanelOptions`: add `@property {import("./llm/shader-prompt.js").GenerationPromptMode} [initialPromptMode]`, `@property {((mode: import("./llm/shader-prompt.js").GenerationPromptMode) => void) | null} [onPromptModeChange]`, and include `promptMode: import("./llm/shader-prompt.js").GenerationPromptMode` on `requestGenerate`.
     - `CustomShaderPanelHandle`: add `getPromptMode` and `setPromptMode`.
     - `DirectLlmRunner`: add optional `promptMode` to `generate(...)`.
   - In `createDirectLlmRunner.generate({ prompt, promptMode = DEFAULT_GENERATION_PROMPT_MODE, onStageChange })`:
     - Forward `promptMode: sanitizeGenerationPromptMode(promptMode)` to the initial `generateShaderFn` call.
     - Leave the automatic `INVALID_GLSL` repair retry and `repair(...)` without a `promptMode` override so repairs always use `SHADER_SYSTEM_PROMPT`.
   - In `createCustomShaderPanel`:
     - Track `let promptMode = sanitizeGenerationPromptMode(options.initialPromptMode);`.
     - In `syncUI()`, sync `el.promptModeEl.value = promptMode` and `el.promptModeEl.disabled = busy`.
     - Listen for `"change"` on `el.promptModeEl` to update `promptMode` via `sanitizeGenerationPromptMode` and invoke `onPromptModeChange?.(promptMode)`.
     - On `el.generateBtn` click, snapshot `const selectedPromptMode = sanitizeGenerationPromptMode(el.promptModeEl?.value ?? promptMode);` and pass `{ requestId, prompt: promptText, promptMode: selectedPromptMode }` to `requestGenerate`.
     - Expose `getPromptMode: () => promptMode` and `setPromptMode: (next) => { promptMode = sanitizeGenerationPromptMode(next); }`.
6. Update the browser extension UI and background worker:
   - `extension/popup.html`: inside `#panel-custom` (between `#custom-presets` and `.profile-actions`), add a `.control-row` with `<label for="custom-prompt-mode">Generation Prompt</label>` and `<select id="custom-prompt-mode">` offering `basic` (`Basic (Creative)`) and `detailed` (`Detailed (Guided)`).
   - `src/extension/popup-controller.js`:
     - Bind `customPromptMode: doc.getElementById("custom-prompt-mode")` and pass `promptModeEl: el.customPromptMode`, `initialPromptMode: DEFAULT_AVATAR_SETTINGS.custom.promptMode`, and `onPromptModeChange: (promptMode) => { void applyPatch({ custom: { promptMode } }); }` to `createCustomShaderPanel`.
     - Forward `promptMode` in `requestGenerate` (`{ type: "GENERATE_CUSTOM_SHADER", requestId, prompt, promptMode }`).
     - Sync `customPanel.setPromptMode(settings.custom.promptMode)` during `init()`, inside `subscribeAvatarSettingsChanges`, and inside `syncUI()` (before `customPanel.syncUI()`) so profile imports, Reset Defaults, and cross-window changes always reflect in the dropdown.
   - `extension/background.js`:
     - Import `sanitizeGenerationPromptMode` from `./lib/llm/shader-prompt.js` and `loadStoredAvatarSettings` from `./lib/extension/webext-api.js`.
     - In `handleGenerateOrRepair(message, isRepair)`, when `!isRepair`, resolve `promptMode` from `message.promptMode` if provided (sanitized), otherwise fall back to `sanitizeGenerationPromptMode((await loadStoredAvatarSettings()).custom.promptMode)`, and pass it to the initial `generateShader(...)` call. Keep the automatic `INVALID_GLSL` repair retry and `isRepair === true` path unchanged (always using `SHADER_SYSTEM_PROMPT`).
7. Update the PWA (`index.html`):
   - Inside `#controls-custom` (between `#custom-presets` and `.profile-actions`), add an accessible `<label for="custom-prompt-mode">Generation Prompt</label>` and `<select id="custom-prompt-mode">` with `basic` (`Basic (Creative)`) and `detailed` (`Detailed (Guided)`).
   - Add `promptMode: "basic"` to `customMeta`, include it in `buildEngineSettings()`, preserve it in `onShaderActivated` (`{ ...customMeta, prompt, title, updatedAt }`), and restore it in `applyImportedSettings(next)` (also calling `customPanel?.setPromptMode(next.custom.promptMode)`).
   - Wire `promptModeEl: document.getElementById("custom-prompt-mode")`, `initialPromptMode: customMeta.promptMode`, `onPromptModeChange: (mode) => { customMeta.promptMode = mode; }`, and forward `promptMode` in `requestGenerate` -> `llmRunner.generate({ prompt, promptMode, onStageChange: applyPwaStage })`.
8. Rebuild generated extension bundles (`./build.sh`) so `extension/lib/` and `extension/page-bridge.js` reflect the updated `src/` modules, and check formatting (`./format.sh --check`).

## Files / areas likely to be touched

- `src/llm/shader-prompt.js`
- `src/llm/shader-llm-client.js`
- `src/avatar-settings.js`
- `src/custom-shader-panel.js`
- `src/extension/popup-controller.js`
- `extension/popup.html`
- `extension/background.js`
- `index.html`
- `tests/shader-prompt.test.js`
- `tests/shader-llm-client.test.js`
- `tests/avatar-settings.test.js`
- `tests/custom-shader-panel.test.js`
- `tests/popup-controller.test.js`
- `tests/firefox-extension.test.js`
- `tests/accessibility.test.js`
- `tests/shader-contract.test.js`
- `tests/extension-package.test.js`
- `tests/src-jsdoc-contract.test.js`

## Verification

- **Unit tests (run manually by Luke after `./build.sh`):**
  - `./test.sh` (runs all updated test files plus `tests/src-jsdoc-contract.test.js`, `tests/accessibility.test.js`, and `tests/extension-package.test.js`).
- **Formatting / lint:**
  - `./format.sh --check`
- **Manual checks:**
  - **PWA (`index.html`):** Open the Custom tab, verify the Generation Prompt dropdown defaults to `Basic (Creative)`, generate an avatar and inspect the network request payload (Stage 1 uses `PROMPT_REFINEMENT_SYSTEM_PROMPT`, Stage 2 uses `BASIC_SHADER_SYSTEM_PROMPT`; if a repair triggers, repair uses `SHADER_SYSTEM_PROMPT`). Switch to `Detailed (Guided)`, generate again, and confirm Stage 2 sends `SHADER_SYSTEM_PROMPT`. Export and re-import JSON profile to confirm `custom.promptMode` round-trips.
  - **Extension popup (`extension/`):** Rebuild with `./build-extension.sh`, reload the unpacked extension, verify the Generation Prompt dropdown persists across popup reopen, syncs on Reset Defaults and JSON import, and routes `basic` vs `detailed` cleanly through `background.js` while repairs always use `SHADER_SYSTEM_PROMPT`.

## Risks / pitfalls to watch

- **Do not import `src/llm/shader-prompt.js` from `src/avatar-settings.js`:** `scripts/build-extension.js` bundles `src/avatar-settings.js` into `extension/page-bridge.js`, and `tests/extension-package.test.js` explicitly forbids any `src/llm/*` prompt constants in `page-bridge.js`. Keep `CUSTOM_PROMPT_MODES` self-contained in `src/avatar-settings.js`.
- **Keep Stage 1 and repair strictly untouched:** `buildRefinementMessages`, `PROMPT_REFINEMENT_SYSTEM_PROMPT`, `buildRepairMessages`, and `SHADER_SYSTEM_PROMPT` must stay unchanged; `generateShader` must ignore `promptMode` whenever `repairContext` is set.
- **Avoid storage-write race on fast generate clicks:** Passing `promptMode` directly in the `GENERATE_CUSTOM_SHADER` runtime message guarantees `extension/background.js` uses the exact selection even if the user changes the dropdown and clicks Generate immediately.
- **Preserve `customMeta.promptMode` in `index.html`:** `onShaderActivated` currently reassigns `customMeta = { prompt, title, updatedAt }`; it must preserve `promptMode` so subsequent profile exports don't drop the user's selected mode.
- **JSDoc and accessibility contracts:** Every new export and `@typedef` in `src/` must have complete JSDoc and be listed in `tests/src-jsdoc-contract.test.js`; `<select id="custom-prompt-mode">` must have a matching `<label for="custom-prompt-mode">` in both `index.html` and `extension/popup.html`.
