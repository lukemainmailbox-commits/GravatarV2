# Custom Shader Starter Prompts: Character vs. Scene Labels & 3+3 Examples — TDD Implementation Plan

> Specification / natural-language plan: [custom-shader-starter-prompts-character-scene.plan.md](./custom-shader-starter-prompts-character-scene.plan.md)

## Goal

Implement [custom-shader-starter-prompts-character-scene.plan.md](./custom-shader-starter-prompts-character-scene.plan.md) using strict **Red -> Green -> Refactor** TDD so `STARTER_AVATAR_PROMPTS` defines 3 Character and 3 Scene examples, both UIs render clearly labeled **Character** and **Scene** chip groups in 1:1 parity with `STARTER_AVATAR_PROMPTS`, and clicking a chip automatically syncs `#custom-prompt-mode` safely.

## Scope

### In Scope

- `src/llm/shader-prompt.js`
- `src/custom-shader-panel.js`
- `extension/popup.html` & `extension/popup.css`
- `src/pwa/index.html` & `src/pwa/styles/site.css`
- `SHADER_PROMPT.md`
- `extension/lib/*` & `extension/page-bridge.js` (rebuilt via `./build-extension.sh extension`)
- Test files:
  - `tests/shader-prompt.test.js`
  - `tests/custom-shader-panel.test.js`
  - `tests/popup-controller.test.js`
  - `tests/accessibility.test.js`
  - `tests/extension-package.test.js`
  - `tests/src-jsdoc-contract.test.js` (regression verification)

### Out of Scope

- Changing Stage 1/2/3 system prompt wording, `src/llm/shader-llm-client.js`, `src/avatar-settings.js`, `src/shaders/*`, `src/avatar-engine.js`, or `src/pwa/sw.js`.
- Dynamically creating preset chip DOM nodes in JS.
- Running unit tests automatically (per Luke's Coding Harness, Luke runs unit tests manually).

---

## Requirements Traceability Matrix

| ID | Requirement / Behavior | TDD Phase | Source File(s) | Target Test File(s) |
| --- | --- | --- | --- | --- |
| `STP-1` | `STARTER_AVATAR_PROMPTS` exports 6 frozen entries (3 `"character"` + 3 `"scene"`), each with non-empty `label`, sanitized `prompt <= MAX_CUSTOM_PROMPT_LENGTH`, valid `promptMode`, and zero embedding in Stage 1 prompts | Phase 1 | `src/llm/shader-prompt.js` | `tests/shader-prompt.test.js`, `tests/src-jsdoc-contract.test.js` |
| `STP-2` | Clicking a starter chip in `createCustomShaderPanel` syncs `promptMode` + `#custom-prompt-mode` + `onPromptModeChange` when `data-prompt-mode` is valid and `!isBusy()`, while guarding busy state, missing/invalid attributes, missing `promptModeEl`, and no-op same-mode clicks | Phase 2 | `src/custom-shader-panel.js` | `tests/custom-shader-panel.test.js`, `tests/popup-controller.test.js` |
| `STP-3` | `extension/popup.html` & `src/pwa/index.html` group `#custom-presets` into clearly labeled **Character** (3 chips) and **Scene** (3 chips) subgroups in exact 1:1 parity with `STARTER_AVATAR_PROMPTS`, styled cleanly in `popup.css` and `site.css` | Phase 3 | `extension/popup.html`, `extension/popup.css`, `src/pwa/index.html`, `src/pwa/styles/site.css` | `tests/accessibility.test.js`, `tests/extension-package.test.js` |
| `STP-4` | Docs sync (`SHADER_PROMPT.md`), extension bundle rebuild (`./build-extension.sh extension`), and static verification (`deno check`, `deno lint`, `deno fmt --check`) | Phase 4 | `SHADER_PROMPT.md`, `extension/lib/*`, `extension/page-bridge.js` | `tests/extension-package.test.js`, `tests/src-jsdoc-contract.test.js` |

---

## TDD Workflow & Harness Rules

1. **Red**: Write/update failing deterministic `Deno.test` assertions for each phase before editing production code.
2. **Green**: Apply the smallest clean edit satisfying the assertions without adding unnecessary abstractions or file header comments.
3. **Refactor**: Keep HTML, CSS, and JS concise and consistent with existing codebase patterns.
4. **Manual Test Execution**: Per Luke's Coding Harness, do **not** run `deno test` or `./test.sh`; report modified test files and exact commands for Luke to run manually.

---

## Ordered Phased TDD Implementation Steps

### Phase 1: Typed 3+3 `STARTER_AVATAR_PROMPTS` Data Contract (`STP-1`)

**Target Source**: `src/llm/shader-prompt.js`
**Target Tests**: `tests/shader-prompt.test.js`

#### Red — Tests to Write First
- **Happy paths** (in `SPT-5`):
  - Assert `Object.isFrozen(STARTER_AVATAR_PROMPTS) === true` and `STARTER_AVATAR_PROMPTS.length === 6`.
  - Assert every entry is frozen, has non-empty `label`, non-empty `prompt` with `prompt.length <= MAX_CUSTOM_PROMPT_LENGTH` and `sanitizePromptDescription(item.prompt) === item.prompt`, and `GENERATION_PROMPT_MODES.includes(item.promptMode)`.
  - Assert exactly 3 entries have `promptMode === "character"` (`["Neon Fox", "Aurora Jelly", "Hologram Owl"]`) and exactly 3 entries have `promptMode === "scene"` (`["Solar Crystal", "Neon Highway", "Aurora Ocean"]`).
  - Assert no duplicate labels or duplicate prompts exist.
- **Anti-leakage / sad paths** (in `SPT-2`):
  - Existing loop over `STARTER_AVATAR_PROMPTS` confirms none of the 6 starter prompts are embedded in `CHARACTER_REFINEMENT_SYSTEM_PROMPT` or `SCENE_REFINEMENT_SYSTEM_PROMPT`.

#### Green — Implementation Changes
- Update `StarterAvatarPrompt` typedef in `src/llm/shader-prompt.js` to include `@property {GenerationPromptMode} promptMode`.
- Add `promptMode: "character"` to `Neon Fox`, `Aurora Jelly`, `Hologram Owl`, `promptMode: "scene"` to `Solar Crystal`, and append frozen `Neon Highway` and `Aurora Ocean` entries with `promptMode: "scene"`.

---

### Phase 2: Automatic `promptMode` Sync on Starter Chip Click (`STP-2`)

**Target Source**: `src/custom-shader-panel.js`
**Target Tests**: `tests/custom-shader-panel.test.js`, `tests/popup-controller.test.js`

#### Red — Tests to Write First
- **`tests/custom-shader-panel.test.js`**:
  - **Happy paths**:
    - Clicking a chip with `data-prompt` and `data-prompt-mode="scene"` while current mode is `"character"` fills `promptEl` / `promptCountEl`, updates `getPromptMode()` to `"scene"`, sets `promptModeEl.value = "scene"`, and fires `onPromptModeChange("scene")` once.
    - Clicking a chip with `data-prompt-mode="character"` switches back to `"character"`, updates `promptModeEl.value`, and fires `onPromptModeChange("character")` once.
    - Clicking a chip whose `data-prompt-mode` already matches the active mode fills the prompt without firing a redundant `onPromptModeChange`.
    - Clicking a nested child element inside a chip (resolved via `target.closest("[data-prompt]")`) reads both `data-prompt` and `data-prompt-mode` from the chip button.
    - Works without throwing when `promptModeEl` is omitted (`omitPromptModeEl: true`), still updating `getPromptMode()` and calling `onPromptModeChange`.
  - **Sad / edge paths**:
    - Clicking a chip while `isBusy()` (`refining`, `sleeping`, `generating`, `repairing`) does **not** change `getPromptMode()`, does **not** mutate `promptModeEl.value`, and does **not** call `onPromptModeChange`.
    - Clicking a chip with missing `data-prompt-mode`, legacy `"basic"` / `"detailed"`, or arbitrary invalid value (including mock `getAttribute: () => "Neon glowing fox"`) leaves the active `promptMode` unchanged and does **not** call `onPromptModeChange`.
- **`tests/popup-controller.test.js`**:
  - Clicking a Scene starter chip inside `#custom-presets` updates `#custom-prompt-mode` to `"scene"` and persists `custom.promptMode === "scene"` into extension storage via `applyPatch`; clicking a Character chip switches and persists back to `"character"`.

#### Green — Implementation Changes
- Import `GENERATION_PROMPT_MODES` in `src/custom-shader-panel.js`.
- In `listen(el.presetsEl, "click", ...)`, read `rawChipMode = chip?.dataset?.promptMode ?? chip?.getAttribute?.("data-prompt-mode")`; if `!isBusy()` and `GENERATION_PROMPT_MODES.includes(rawChipMode)`, sync `el.promptModeEl.value`, and when `rawChipMode !== promptMode`, set `promptMode = rawChipMode` and call `onPromptModeChange?.(promptMode)`.

---

### Phase 3: Grouped Character / Scene Starter Chips UI & Parity Tests (`STP-3`)

**Target Sources**: `extension/popup.html`, `extension/popup.css`, `src/pwa/index.html`, `src/pwa/styles/site.css`
**Target Tests**: `tests/accessibility.test.js`, `tests/extension-package.test.js`

#### Red — Tests to Write First
- **`tests/accessibility.test.js`**:
  - Import `STARTER_AVATAR_PROMPTS` from `../src/llm/shader-prompt.js`.
  - Extract the `#custom-presets` block from `src/pwa/index.html` and assert:
    - Contains labeled **Character** (`id="custom-presets-character-label"`, `role="group"`, `aria-labelledby="custom-presets-character-label"`) and **Scene** (`id="custom-presets-scene-label"`, `role="group"`, `aria-labelledby="custom-presets-scene-label"`) subgroups.
    - Contains exactly 6 `.chip-btn` buttons (3 with `data-prompt-mode="character"` under Character, 3 with `data-prompt-mode="scene"` under Scene) whose `(label, prompt, promptMode)` tuples match `STARTER_AVATAR_PROMPTS` 1:1.
  - Assert `src/pwa/styles/site.css` defines `.preset-group`, `.preset-group-label`, and mode-specific `.chip-btn[data-prompt-mode=...]` styles (with `forced-colors` safe `.chip-btn` rule preserved).
- **`tests/extension-package.test.js`**:
  - Import `STARTER_AVATAR_PROMPTS` from `../src/llm/shader-prompt.js`.
  - Extract the `#custom-presets` block from `extension/popup.html` and assert the same labeled **Character** and **Scene** subgroups and exact 1:1 `(label, prompt, promptMode)` parity with `STARTER_AVATAR_PROMPTS`.
  - Assert `extension/popup.css` defines `.preset-group`, `.preset-group-label`, and mode-specific `.chip-btn[data-prompt-mode=...]` styles.

#### Green — Implementation Changes
- Update `#custom-presets` in `extension/popup.html` and `src/pwa/index.html` to render the two labeled `Character` and `Scene` groups with 3 chips each and `data-prompt-mode` attributes.
- Update `.preset-chips` and add `.preset-group`, `.preset-group-label`, `.chip-btn[data-prompt-mode="character"]`, and `.chip-btn[data-prompt-mode="scene"]` in `extension/popup.css` and `src/pwa/styles/site.css`.

---

### Phase 4: Docs Sync, Extension Rebuild & Static Verification (`STP-4`)

**Target Files**: `SHADER_PROMPT.md`, `extension/lib/*`, `extension/page-bridge.js`

1. Update the **Built-In Starter Prompts (`STARTER_AVATAR_PROMPTS`)** table in `SHADER_PROMPT.md` with all 6 entries and a `Type` (`Character` / `Scene`) column.
2. Rebuild extension bundles:
   ```bash
   ./build-extension.sh extension
   ```
3. Run static checks only (do **not** run unit tests):
   ```bash
   deno check src/llm/shader-prompt.js src/custom-shader-panel.js tests/shader-prompt.test.js tests/custom-shader-panel.test.js tests/popup-controller.test.js tests/accessibility.test.js tests/extension-package.test.js tests/src-jsdoc-contract.test.js
   deno lint src/llm/shader-prompt.js src/custom-shader-panel.js tests/shader-prompt.test.js tests/custom-shader-panel.test.js tests/popup-controller.test.js tests/accessibility.test.js tests/extension-package.test.js
   deno fmt --check src/llm/shader-prompt.js src/custom-shader-panel.js tests/shader-prompt.test.js tests/custom-shader-panel.test.js tests/popup-controller.test.js tests/accessibility.test.js tests/extension-package.test.js
   ```
4. Report all modified test files and exact commands for Luke to run manually:
   ```bash
   ./test.sh --check tests/shader-prompt.test.js tests/custom-shader-panel.test.js tests/popup-controller.test.js tests/accessibility.test.js tests/extension-package.test.js tests/src-jsdoc-contract.test.js
   ```
   Full suite:
   ```bash
   ./test.sh --check
   ```
