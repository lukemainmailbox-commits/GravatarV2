# Optional prompt refinement toggle and Detailed default prompt mode

## Goal

Give users an explicit toggle in the Custom AI shader studio (both the web live demo / PWA and the browser extension popup) to choose whether their prompt runs through Stage 1 prompt refinement before shader generation (defaulting to enabled / Yes), and change the default Stage 2/3 system prompt mode from `"basic"` (`Basic (Creative)`) to `"detailed"` (`Detailed (Guided)`).

## In scope

- Change `DEFAULT_GENERATION_PROMPT_MODE` in `src/llm/shader-prompt.js` from `"basic"` to `"detailed"`, so `sanitizeGenerationPromptMode`, `buildGenerationMessages`, and `buildRepairMessages` default to `SHADER_SYSTEM_PROMPT`.
- Harden `skipRefinement` handling in `generateShader` (`src/llm/shader-llm-client.js`) so only `skipRefinement === true` skips Stage 1 (`refineShaderPrompt`), while preserving existing `skipRefinement` semantics and automatic default to `"detailed"`.
- Persist `refinePrompt: true` alongside `promptMode: "detailed"` in `AvatarSettings.custom` (`src/avatar-settings.js`), including JSDoc typedefs, sanitization (`typeof rawCustom.refinePrompt === "boolean"` fallback to `true`), `mergeAvatarSettings`, Reset Defaults, cross-window sync, and JSON profile export/import (with legacy profiles missing `promptMode` or `refinePrompt` defaulting cleanly to `"detailed"` and `true`). Keep `src/avatar-settings.js` free of any `src/llm/*` imports so `extension/page-bridge.js` never bundles LLM prompts.
- Extend `createDirectLlmRunner` and `createCustomShaderPanel` in `src/custom-shader-panel.js` with `refinePrompt` state (`initialRefinePrompt`, `onRefinePromptChange`, `getRefinePrompt`, `setRefinePrompt`), `#custom-refine-prompt` checkbox binding (`refinePromptEl`, disabled while busy), `refinePrompt` forwarding in `requestGenerate` / `llmRunner.generate` (mapped to `skipRefinement: !safeRefinePrompt`), and initial busy status set to `"generating"` instead of `"refining"` when `refinePrompt` is `false` so the UI never flashes `"Refining..."` when refinement is opted out.
- Update both UIs (`extension/popup.html` and `index.html`) so `#custom-prompt-mode` selects `Detailed (Guided)` by default (`<option value="detailed" selected>Detailed (Guided)</option>` before `<option value="basic">Basic (Creative)</option>`) and adds an accessible `<input id="custom-refine-prompt" type="checkbox" checked />` + `<label for="custom-refine-prompt">Refine Prompt</label>` control directly below it using existing `.check-row` (popup) and `.control-group` (PWA) styling.
- Wire `#custom-refine-prompt` through `src/extension/popup-controller.js` (`init`, `subscribeAvatarSettingsChanges`, `syncUI`, `applyPatch({ custom: { refinePrompt } })`, `GENERATE_CUSTOM_SHADER`), `extension/background.js` (single `loadStoredAvatarSettings()` fallback when `message.promptMode` or `message.refinePrompt` is omitted, initial `saveCustomGenState` status `"generating"` when `!isRepair && !refinePrompt`, and `skipRefinement: !isRepair && !refinePrompt` passed to `generateShader`), and `index.html` (`customMeta`, `buildEngineSettings`, `applyImportedSettings`, `onShaderActivated` preservation, `customPanel`, and `llmRunner.generate`).
- Update documentation (`SHADER_PROMPT.md`, `docs.html`, `README.md`, `PRODUCT_VISION.md`) to reflect `Detailed (Guided)` as the default prompt mode and document the optional `Refine Prompt` toggle (default Yes).
- Rebuild generated extension files (`./build.sh`) and verify formatting (`./format.sh --check`).

## Out of scope

- Changing the text/content of `PROMPT_REFINEMENT_SYSTEM_PROMPT`, `BASIC_SHADER_SYSTEM_PROMPT`, `DETAILED_SHADER_GUIDANCE`, or `SHADER_SYSTEM_PROMPT`.
- Changing Stage 3 repair behavior (Stage 3 already skips Stage 1 refinement and already respects `promptMode`; when refinement was skipped during generation, `refinedPrompt` is `""` and `<refined_prompt>` is cleanly omitted from repairs as well).
- Adding duplicate prompt-mode or prompt-refinement controls to `extension/options.html`.
- Migrating or overwriting already-saved user `AvatarSettings.custom.promptMode` values in storage (existing users who explicitly saved `"basic"` keep `"basic"`; new installs, Reset Defaults, and profiles without `promptMode` get `"detailed"`).
- Adding new CSS rules (existing `.check-row` in `extension/popup.css` and `.control-group` in `styles/site.css` already style the checkbox cleanly).

## Steps

1. Write / update unit & contract tests first (see [prompt-refinement-option-and-detailed-default-tdd.plan.md](./prompt-refinement-option-and-detailed-default-tdd.plan.md)).
2. Update `src/llm/shader-prompt.js`:
   - Change `DEFAULT_GENERATION_PROMPT_MODE` from `"basic"` to `"detailed"`.
   - Confirm JSDoc comments on `DEFAULT_GENERATION_PROMPT_MODE`, `sanitizeGenerationPromptMode`, `buildGenerationMessages`, and `buildRepairMessages` remain accurate.
3. Update `src/llm/shader-llm-client.js`:
   - In `generateShader`, use strict `const shouldSkipRefinement = skipRefinement === true;` so only an explicit `true` skips Stage 1 (`refineShaderPrompt`).
   - Preserve the existing `skipRefinement` default (`false`) and inherit the new `"detailed"` default from `DEFAULT_GENERATION_PROMPT_MODE`.
4. Update `src/avatar-settings.js`:
   - Add `@property {boolean} refinePrompt` to the `CustomAvatarSettings` typedef.
   - Update `DEFAULT_AVATAR_SETTINGS.custom` to `promptMode: "detailed"` and `refinePrompt: true`.
   - In `sanitizeAvatarSettings`, validate `rawCustom.refinePrompt` with `typeof rawCustom.refinePrompt === "boolean" ? rawCustom.refinePrompt : d.custom.refinePrompt`.
   - Keep `src/avatar-settings.js` free of any `src/llm/*` imports so `extension/page-bridge.js` never bundles LLM prompt constants.
5. Update `src/custom-shader-panel.js`:
   - Update JSDoc typedefs:
     - `CustomShaderPanelElements`: add `@property {HTMLInputElement | null} [refinePromptEl]`.
     - `CustomShaderPanelOptions`: add `@property {boolean} [initialRefinePrompt]`, `@property {((enabled: boolean) => void) | null} [onRefinePromptChange]`, and `refinePrompt: boolean` on `requestGenerate`.
     - `CustomShaderPanelHandle`: add `getRefinePrompt` and `setRefinePrompt`.
     - `DirectLlmRunner`: add optional `refinePrompt?: boolean` on `generate(...)`.
   - In `createDirectLlmRunner.generate({ prompt, promptMode = DEFAULT_GENERATION_PROMPT_MODE, refinePrompt = true, onStageChange })`:
     - Normalize `const safeRefinePrompt = typeof refinePrompt === "boolean" ? refinePrompt : true;`.
     - Forward `skipRefinement: !safeRefinePrompt` and `promptMode: sanitizeGenerationPromptMode(promptMode)` to the initial `generateShaderFn` call.
     - Keep automatic `INVALID_GLSL` repair retry passing `repairContext`, `refinedPrompt` (which will be `""` when skipped), and `promptMode`.
   - In `createCustomShaderPanel`:
     - Track `let refinePrompt = typeof options.initialRefinePrompt === "boolean" ? options.initialRefinePrompt : true;`.
     - In `syncUI()`, sync `el.refinePromptEl.checked = refinePrompt` and `el.refinePromptEl.disabled = busy`.
     - Listen for `"change"` on `el.refinePromptEl` to update `refinePrompt = Boolean(el.refinePromptEl?.checked)` and call `onRefinePromptChange?.(refinePrompt)`.
     - On `el.generateBtn` click, snapshot `const selectedRefinePrompt = typeof el.refinePromptEl?.checked === "boolean" ? el.refinePromptEl.checked : refinePrompt;`, set initial `genState.status` to `selectedRefinePrompt ? "refining" : "generating"`, and pass `{ requestId, prompt: promptText, promptMode: selectedPromptMode, refinePrompt: selectedRefinePrompt }` to `requestGenerate`.
     - Expose `getRefinePrompt: () => refinePrompt` and `setRefinePrompt: (next) => { refinePrompt = typeof next === "boolean" ? next : true; if (el.refinePromptEl) el.refinePromptEl.checked = refinePrompt; }`.
6. Update the browser extension UI, controller, and background worker:
   - `extension/popup.html`: update `#custom-prompt-mode` so `<option value="detailed" selected>Detailed (Guided)</option>` appears before `<option value="basic">Basic (Creative)</option>`, and add `<div class="check-row"><input id="custom-refine-prompt" type="checkbox" checked /><label for="custom-refine-prompt">Refine Prompt</label></div>` directly below it.
   - `src/extension/popup-controller.js`:
     - Bind `customRefinePrompt: doc.getElementById("custom-refine-prompt")` and pass `refinePromptEl: el.customRefinePrompt`, `initialRefinePrompt: DEFAULT_AVATAR_SETTINGS.custom.refinePrompt`, and `onRefinePromptChange: (refinePrompt) => { void applyPatch({ custom: { refinePrompt } }); }` to `createCustomShaderPanel`.
     - Forward `refinePrompt` in `requestGenerate` (`{ type: "GENERATE_CUSTOM_SHADER", requestId, prompt, promptMode, refinePrompt }`).
     - Sync `customPanel.setRefinePrompt(settings.custom.refinePrompt)` in `init()`, `subscribeAvatarSettingsChanges`, and `syncUI()` (alongside `setPromptMode`).
   - `extension/background.js`:
     - In `handleGenerateOrRepair(message, isRepair)`, when `!isRepair`, load stored settings once if `message.promptMode === undefined || typeof message.refinePrompt !== "boolean"`, resolving `promptMode` (sanitized) and `refinePrompt` (boolean, falling back to stored `custom.refinePrompt`).
     - Pass initial `status: isRepair ? "repairing" : refinePrompt ? "refining" : "generating"` to `saveCustomGenState`.
     - Pass `skipRefinement: !isRepair && !refinePrompt` to `generateShader`.
7. Update the PWA (`index.html`):
   - Update `#custom-prompt-mode` so `<option value="detailed" selected>Detailed (Guided)</option>` appears before `<option value="basic">Basic (Creative)</option>`.
   - Add `<div class="control-group"><input id="custom-refine-prompt" type="checkbox" checked /><label for="custom-refine-prompt">Refine Prompt</label></div>` directly below it.
   - Initialize `customMeta = { prompt: "", title: "", updatedAt: 0, promptMode: "detailed", refinePrompt: true }`.
   - Include `refinePrompt: customMeta.refinePrompt` in `buildEngineSettings()`.
   - In `applyImportedSettings(next)`, restore `refinePrompt: next.custom.refinePrompt` and call `customPanel?.setRefinePrompt(next.custom.refinePrompt)`.
   - Confirm `onShaderActivated` keeps `{ ...customMeta, prompt, title, updatedAt }` so both `promptMode` and `refinePrompt` are preserved.
   - Wire `refinePromptEl: document.getElementById("custom-refine-prompt")`, `initialRefinePrompt: customMeta.refinePrompt`, `onRefinePromptChange: (enabled) => { customMeta.refinePrompt = enabled; }`, and forward `refinePrompt` in `requestGenerate` -> `llmRunner.generate({ prompt, promptMode, refinePrompt, onStageChange: applyPwaStage })`.
8. Update documentation (`SHADER_PROMPT.md`, `docs.html`, `README.md`, `PRODUCT_VISION.md`) to reflect `Detailed (Guided)` as the default prompt mode and document the optional `Refine Prompt` toggle (`AvatarSettings.custom.refinePrompt`, default `true`).
9. Rebuild generated extension bundles (`./build.sh`) so `extension/lib/*` and `extension/page-bridge.js` reflect the updated `src/` modules, and check formatting (`./format.sh --check`).

## Files / areas likely to be touched

- `src/llm/shader-prompt.js`
- `src/llm/shader-llm-client.js`
- `src/avatar-settings.js`
- `src/custom-shader-panel.js`
- `src/extension/popup-controller.js`
- `extension/popup.html`
- `extension/background.js`
- `index.html`
- `SHADER_PROMPT.md`
- `docs.html`
- `README.md`
- `PRODUCT_VISION.md`
- `tests/shader-prompt.test.js`
- `tests/shader-llm-client.test.js`
- `tests/avatar-settings.test.js`
- `tests/custom-shader-panel.test.js`
- `tests/popup-controller.test.js`
- `tests/firefox-extension.test.js`
- `tests/accessibility.test.js`
- `tests/shader-contract.test.js`
- `tests/extension-package.test.js`
- `tests/docs-search.test.js`
- `tests/src-jsdoc-contract.test.js` (verify no regressions)

## Verification

- **Unit tests (run manually by Luke after `./build.sh`):**
  - `./test.sh` (per repo rules, the agent does not run tests).
- **Formatting / lint:**
  - `./format.sh --check`
- **Manual checks:**
  - **PWA (`index.html`):** Open the Custom tab; verify Generation Prompt defaults to `Detailed (Guided)` and Refine Prompt is checked by default. Generate with Refine Prompt checked and confirm 2 LLM calls (Stage 1 `PROMPT_REFINEMENT_SYSTEM_PROMPT` -> Stage 2 `SHADER_SYSTEM_PROMPT`), with UI showing `Refining...` then `Generating...`. Uncheck Refine Prompt and generate again: confirm 1 LLM call directly to Stage 2 with `SHADER_SYSTEM_PROMPT`, no `<refined_prompt>` tag, UI goes directly to `Generating...` without flashing `Refining...`, and both controls lock while busy. Switch to `Basic (Creative)` with Refine Prompt unchecked and confirm 1 call using `BASIC_SHADER_SYSTEM_PROMPT`. Export and re-import JSON profile to verify both `custom.promptMode` and `custom.refinePrompt` round-trip.
  - **Extension popup (`extension/`):** Rebuild with `./build.sh`, reload the unpacked extension, confirm defaults are `Detailed (Guided)` and Refine Prompt checked, toggle both and reopen popup to confirm persistence, click Reset Defaults to confirm reset to `Detailed (Guided)` + Refine Prompt checked, and verify `background.js` sends 1 vs 2 requests accordingly and preserves repair behavior.

## Risks / pitfalls to watch

- **Initial `"refining"` status flash when refinement is disabled:** Both `src/custom-shader-panel.js` (`generateBtn` click handler) and `extension/background.js` (`saveCustomGenState` before `generateShader`) currently hardcode `"refining"` for non-repair requests; both must branch to `refinePrompt ? "refining" : "generating"`.
- **Storage-write race on fast generate clicks:** Forward `refinePrompt` directly inside `GENERATE_CUSTOM_SHADER` (just like `promptMode`) so toggling the checkbox and clicking Generate immediately uses the exact checkbox state without waiting for storage write completion.
- **Existing stored settings vs defaults:** Changing `DEFAULT_AVATAR_SETTINGS.custom.promptMode` to `"detailed"` does not alter already-stored `"basic"` values in user profiles or extension storage; Reset Defaults and fresh installs/imports without `promptMode` will receive `"detailed"`.
- **Bundle isolation:** Keep `src/avatar-settings.js` free of any `src/llm/*` imports so `extension/page-bridge.js` never bundles LLM prompt constants.
- **HTML option & accessibility contract tests:** `tests/accessibility.test.js` and `tests/extension-package.test.js` assert exact HTML structure for `#custom-prompt-mode` — update those assertions to expect `detailed` selected by default and add matching assertions for `<input id="custom-refine-prompt" type="checkbox" checked />` + `<label for="custom-refine-prompt">Refine Prompt</label>`.
