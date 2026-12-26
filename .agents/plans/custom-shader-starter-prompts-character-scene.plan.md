# Custom Shader Starter Prompts: Character vs. Scene Labels & 3+3 Examples Plan

## Goal

Clearly label the Custom AI shader starter prompt chips as **Character** or **Scene** examples in both the browser extension popup and the web PWA sandbox, expand the starter set from 4 examples (3 characters, 1 scene) to **6 examples (3 characters, 3 scenes)**, and automatically sync the **Avatar Type** (`#custom-prompt-mode`) dropdown whenever a starter chip is clicked.

## Scope

### In Scope

- **`src/llm/shader-prompt.js`**:
  - Add `@property {GenerationPromptMode} promptMode` to the `StarterAvatarPrompt` JSDoc typedef.
  - Expand `STARTER_AVATAR_PROMPTS` from 4 to 6 frozen entries — **3 `"character"`** and **3 `"scene"`**:
    1. **Neon Fox** (`"character"`, existing): `"Geometric cybernetic neon fox mask floating in dark space, glowing cyan whiskers pulsing to voice"`
    2. **Aurora Jelly** (`"character"`, existing): `"Bioluminescent deep-sea jellyfish with flowing aurora ribbons and trailing tentacles reacting to speech"`
    3. **Hologram Owl** (`"character"`, existing): `"Minimalist holographic golden owl emblem with concentric audio spectrum rings and subtle scanlines"`
    4. **Solar Crystal** (`"scene"`, existing): `"Floating faceted obsidian and solar-amber crystal core with orbiting harmonic plasma rings"`
    5. **Neon Highway** (`"scene"`, new): `"Synthwave desert canyon highway racing toward a glowing sliced sunset with neon grid floor and mountain peaks pulsing to voice"`
    6. **Aurora Ocean** (`"scene"`, new): `"Bioluminescent moonlit ocean waves under a glowing aurora borealis horizon with sky ribbons and water reflections pulsing to voice"`
    - *(Optional swap before implementation: if you want one of the two new Scene chips to highlight an overlay instead of a second landscape, **Aurora Ocean** can be replaced with **Cyber HUD** — `"Minimalist glowing cyan corner HUD frame with pulsing audio spectrum bars around an open dark center for camera overlay"`.)*
- **`src/custom-shader-panel.js`**:
  - Import `GENERATION_PROMPT_MODES` from `./llm/shader-prompt.js`.
  - In the `presetsEl` click listener, read `data-prompt-mode` from the clicked chip (`chip?.dataset?.promptMode ?? chip?.getAttribute?.("data-prompt-mode")`).
  - When `!isBusy()` and the attribute is a valid mode in `GENERATION_PROMPT_MODES` (`"character"` or `"scene"`), sync `el.promptModeEl.value` and, if the mode changed, update `promptMode` and invoke `onPromptModeChange?.(promptMode)` so the extension popup and PWA persist the matching Avatar Type automatically.
  - When `isBusy()` (in-flight generation/repair) or when `data-prompt-mode` is absent/invalid, keep `promptMode` unchanged and do not fire `onPromptModeChange`.
- **`extension/popup.html` & `src/pwa/index.html`**:
  - Keep `#custom-presets` as the outer container (`id="custom-presets" class="preset-chips" role="group" aria-label="Starter avatar ideas"`) and group the 6 starter chips into two explicitly labeled subgroups:
    - **Character** group (`role="group" aria-labelledby="custom-presets-character-label"`): visible label `<span id="custom-presets-character-label" class="preset-group-label">Character</span>` + 3 `.chip-btn` buttons with `data-prompt-mode="character"` and exact `data-prompt` strings matching `STARTER_AVATAR_PROMPTS`.
    - **Scene** group (`role="group" aria-labelledby="custom-presets-scene-label"`): visible label `<span id="custom-presets-scene-label" class="preset-group-label">Scene</span>` + 3 `.chip-btn` buttons with `data-prompt-mode="scene"` and exact `data-prompt` strings matching `STARTER_AVATAR_PROMPTS`.
- **`extension/popup.css` & `src/pwa/styles/site.css`**:
  - Style `.preset-chips` as a compact vertical stack of `.preset-group` rows with `.preset-group-label` headings and subtle visual accent differentiation for `.chip-btn[data-prompt-mode="character"]` vs. `.chip-btn[data-prompt-mode="scene"]`, preserving WCAG 2.2 AA contrast, `:focus-visible` outlines, 400% zoom reflow, and `@media (forced-colors: active)` border rules.
- **`SHADER_PROMPT.md`**:
  - Update the **Built-In Starter Prompts (`STARTER_AVATAR_PROMPTS`)** table to list all 6 entries with a **Type** (`Character` / `Scene`) column.
- **Generated extension artifacts**:
  - Rebuild `extension/lib/*` and `extension/page-bridge.js` via `./build-extension.sh extension` so `extension/lib/llm/shader-prompt.js` and `extension/lib/custom-shader-panel.js` stay in sync (and `extension/page-bridge.js` remains free of `src/llm/*`).
- **Unit tests**:
  - Update `tests/shader-prompt.test.js`, `tests/custom-shader-panel.test.js`, `tests/popup-controller.test.js`, `tests/accessibility.test.js`, and `tests/extension-package.test.js`.

### Out of Scope

- Changing Stage 1/2/3 system prompt wording (`CHARACTER_*` or `SCENE_*`), `src/llm/shader-llm-client.js`, `src/avatar-settings.js`, `src/shaders/*`, `src/avatar-engine.js`, or `src/pwa/sw.js`.
- Dynamically injecting starter chip DOM nodes via JavaScript (keeping static semantic HTML avoids FOUC, preserves zero-`innerHTML` compliance, and is kept in lockstep with `STARTER_AVATAR_PROMPTS` by automated parity tests).
- Running unit tests automatically (per Luke's Coding Harness, Luke runs unit tests manually).

## Ordered Steps

1. **Write/update failing unit tests first** across `tests/shader-prompt.test.js`, `tests/custom-shader-panel.test.js`, `tests/popup-controller.test.js`, `tests/accessibility.test.js`, and `tests/extension-package.test.js` (TDD Red phase — see [custom-shader-starter-prompts-character-scene-tdd.plan.md](./custom-shader-starter-prompts-character-scene-tdd.plan.md)).
2. **Update `src/llm/shader-prompt.js`**: add `promptMode` to `StarterAvatarPrompt` JSDoc and expand `STARTER_AVATAR_PROMPTS` to 3 `"character"` + 3 `"scene"` frozen items.
3. **Update `src/custom-shader-panel.js`**: sync `promptMode`, `#custom-prompt-mode`, and `onPromptModeChange` on starter chip click when `data-prompt-mode` is valid and `!isBusy()`.
4. **Update `extension/popup.html`, `extension/popup.css`, `src/pwa/index.html`, and `src/pwa/styles/site.css`**: render the 6 grouped Character/Scene starter chips with `data-prompt-mode` attributes and accessible styling.
5. **Update `SHADER_PROMPT.md`**: sync the Built-In Starter Prompts table to all 6 Character/Scene entries.
6. **Rebuild extension bundles and run static checks**: run `./build-extension.sh extension`, `deno check`, `deno lint`, and `deno fmt --check`.
7. **Hand off modified test files and exact `./test.sh` commands** for Luke to run manually (do NOT run unit tests automatically).

## Files / Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `src/llm/shader-prompt.js` | Edit | Add `promptMode` to `StarterAvatarPrompt` and expand `STARTER_AVATAR_PROMPTS` to 3 Character + 3 Scene entries |
| `src/custom-shader-panel.js` | Edit | Auto-sync `promptMode` and `#custom-prompt-mode` when clicking a starter chip with `data-prompt-mode` (guarded by `!isBusy()` and valid mode allowlist) |
| `extension/popup.html` | Edit | Group `#custom-presets` into labeled **Character** (3 chips) and **Scene** (3 chips) rows with `data-prompt-mode` |
| `extension/popup.css` | Edit | Add compact `.preset-group`, `.preset-group-label`, and Character/Scene chip accent styling (with `forced-colors` support) |
| `src/pwa/index.html` | Edit | Mirror the same labeled **Character** (3 chips) and **Scene** (3 chips) groups with `data-prompt-mode` in `#custom-presets` |
| `src/pwa/styles/site.css` | Edit | Add matching `.preset-group`, `.preset-group-label`, and Character/Scene chip styling (reflow & `forced-colors` safe) |
| `SHADER_PROMPT.md` | Edit | Document all 6 starter prompts and their Character/Scene types |
| `extension/lib/*`, `extension/page-bridge.js` | Rebuild | Sync generated extension bundles via `./build-extension.sh extension` |
| `tests/shader-prompt.test.js` | Edit | Assert 6 frozen entries (3 `"character"`, 3 `"scene"`), valid lengths/sanitization, and non-embedding in Stage 1 prompts |
| `tests/custom-shader-panel.test.js` | Edit | Assert chip click switches `promptMode` + notifies `onPromptModeChange`, respects `isBusy()` lock, ignores missing/invalid `data-prompt-mode`, and avoids redundant callbacks |
| `tests/popup-controller.test.js` | Edit | Assert clicking a Scene starter chip updates and persists `settings.custom.promptMode` via `applyPatch` |
| `tests/accessibility.test.js` | Edit | Assert `src/pwa/index.html` `#custom-presets` exposes labeled Character/Scene groups and exact 1:1 parity with `STARTER_AVATAR_PROMPTS`, and `site.css` styles `.preset-group` / `.preset-group-label` |
| `tests/extension-package.test.js` | Edit | Assert `extension/popup.html` `#custom-presets` exposes labeled Character/Scene groups and exact 1:1 parity with `STARTER_AVATAR_PROMPTS`, and `popup.css` styles `.preset-group` / `.preset-group-label` |

## Edge Cases & Pitfalls to Account For

- **Busy-state lock on chip click**: Clicking a starter chip while a generation or repair request is in flight (`refining`, `sleeping`, `generating`, `repairing`) must **not** change `promptMode` or invoke `onPromptModeChange`, matching `#custom-prompt-mode.disabled = true`.
- **Missing or invalid `data-prompt-mode` attribute**: Only accept values explicitly in `GENERATION_PROMPT_MODES` (`"character"` | `"scene"`). If `data-prompt-mode` is omitted or invalid (including mock elements whose `getAttribute()` ignores the attribute name), leave the user's current `promptMode` untouched.
- **No redundant persistence writes**: Clicking a chip whose `data-prompt-mode` already equals the current `promptMode` should update the textarea without firing a redundant `onPromptModeChange` call.
- **Zero drift between JS and HTML**: Keep `STARTER_AVATAR_PROMPTS` as the single source of truth checked by unit tests against both `extension/popup.html` and `src/pwa/index.html`.
- **Popup width & 400% zoom reflow**: Ensure the 2 grouped rows wrap cleanly inside the 380px extension popup and at 400% zoom in the PWA without horizontal overflow.
- **Accessibility**: Inner groups use `role="group"` with `aria-labelledby` pointing to visible `Character` and `Scene` labels, preserving WCAG 2.5.3 (Label in Name), `:focus-visible`, and `forced-colors: active`.

## Verification

### Static Checks (during implementation)

```bash
./build-extension.sh extension
deno check src/llm/shader-prompt.js src/custom-shader-panel.js tests/shader-prompt.test.js tests/custom-shader-panel.test.js tests/popup-controller.test.js tests/accessibility.test.js tests/extension-package.test.js
deno lint src/llm/shader-prompt.js src/custom-shader-panel.js tests/shader-prompt.test.js tests/custom-shader-panel.test.js tests/popup-controller.test.js tests/accessibility.test.js tests/extension-package.test.js
deno fmt --check src/llm/shader-prompt.js src/custom-shader-panel.js tests/shader-prompt.test.js tests/custom-shader-panel.test.js tests/popup-controller.test.js tests/accessibility.test.js tests/extension-package.test.js
```

### Automated Unit Tests (run manually by Luke)

```bash
./test.sh --check tests/shader-prompt.test.js tests/custom-shader-panel.test.js tests/popup-controller.test.js tests/accessibility.test.js tests/extension-package.test.js tests/src-jsdoc-contract.test.js
```

Full suite:

```bash
./test.sh --check
```

### Manual UI Checks

1. Open the PWA (`src/pwa/index.html#custom`) and extension popup (`Custom` tab): confirm 3 chips appear under **Character** (`Neon Fox`, `Aurora Jelly`, `Hologram Owl`) and 3 chips appear under **Scene** (`Solar Crystal`, `Neon Highway`, `Aurora Ocean`) with clean wrapping and readable labels.
2. Click `Neon Highway` while **Avatar Type** is `Character / Avatar`: confirm the textarea fills with the highway prompt AND **Avatar Type** switches automatically to `Scene / Background` (and persists across popup reopen).
3. Click `Neon Fox`: confirm **Avatar Type** switches back to `Character / Avatar`.
4. Start a generation and click a chip of the opposite type while busy: confirm **Avatar Type** remains locked until generation finishes or is cancelled.
