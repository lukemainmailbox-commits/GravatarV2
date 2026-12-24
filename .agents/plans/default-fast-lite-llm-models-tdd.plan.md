# Default Fast-Lite LLM Models Across Providers — TDD Implementation Plan

> Specification / natural language plan: [default-fast-lite-llm-models.plan.md](./default-fast-lite-llm-models.plan.md)

## Goal

Implement [default-fast-lite-llm-models.plan.md](./default-fast-lite-llm-models.plan.md) via strict **Red → Green → Refactor** TDD so all provider/endpoint defaults select each provider's fast, lightweight, retry-friendly equivalent of `gemini-3.5-flash-lite` while keeping higher-tier models selectable and all retired-model migrations, UI bindings, docs, and rebuilt artifacts verified by deterministic tests.

## Scope

### In Scope
- `src/llm/shader-llm-client.js`: update `LLM_PROVIDERS.gemini` (`defaultModel`, `models` order/labels, `hint`), `LLM_PROVIDERS.anthropic` (`defaultModel`, `models` order/labels), `OPENROUTER_MODELS` (`google/gemini-3.5-flash-lite` first, retain `google/gemini-4-hydrogen` as `balanced`), and `LEGACY_MODEL_MIGRATIONS`.
- `src/extension/webext-api.js`: sync `LEGACY_MODEL_MIGRATIONS` for Gemini (`"gemini-3.5-flash-lite"`) and Anthropic (`"claude-haiku-5-5"`).
- `index.html` and `extension/options.html`: update static `#llm-model` placeholder from `gemini-4-hydrogen` to `gemini-3.5-flash-lite`.
- `docs.html`, `README.md`, `PRODUCT_VISION.md`: update default model references, preset ordering notes, OpenRouter default (`google/gemini-3.5-flash-lite`), and `docs.html` `#custom-ai` `data-keywords` (`gemini-3.5-flash-lite`, `gemini-3.8-flash`).
- Rebuilt artifacts: `extension/lib/*` via `./build-extension.sh extension`, and `sw.js` / `dist/pwa/*` via `./build-pwa.sh`.
- Deterministic unit and contract tests in `tests/shader-llm-client.test.js`, `tests/webext-api.test.js`, `tests/custom-shader-panel.test.js`, `tests/accessibility.test.js`, `tests/extension-package.test.js`, `tests/firefox-extension.test.js`, `tests/popup-controller.test.js`, `tests/pwa-service-worker.test.js`, and `tests/docs-search.test.js`.

### Out of Scope
- Changing `isCanonicalRateLimitResponse` or HTTP `503 UNAVAILABLE` high-demand error classification.
- Removing or migrating OpenAI `gpt-5-nano` / `gpt-5-mini` fallback presets (retired by OpenAI on Dec 11, 2026).
- Changing shader system prompts (`src/llm/shader-prompt.js`), token budgets, `thinkingLevel` settings, storage boundaries, or dropdown/UI structure.
- Running automated tests during agent execution (Luke runs them manually).

---

## Requirements Traceability Matrix

| ID | Requirement / Behavior | TDD Phase | Source File(s) | Target Test File(s) |
| --- | --- | --- | --- | --- |
| `DEF-1` | Provider defaults, preset ordering/labels, Gemini `hint`, OpenRouter default (`google/gemini-3.5-flash-lite`), `suggestFallbackModels` ordering, and `LEGACY_MODEL_MIGRATIONS` | Phase 1 | `src/llm/shader-llm-client.js` | `tests/shader-llm-client.test.js` |
| `DEF-2` | Storage-layer `LEGACY_MODEL_MIGRATIONS` and preservation of explicit active, custom, and empty model overrides | Phase 2 | `src/extension/webext-api.js` | `tests/webext-api.test.js` |
| `DEF-3` | Form/panel default switching (`bindLlmConfigForm`, `createCustomShaderPanel`), OpenRouter endpoint switch, and rate-limit fallback suggestion assertions | Phase 3 | `src/llm/shader-llm-client.js` (already updated) | `tests/custom-shader-panel.test.js`, `tests/popup-controller.test.js` |
| `DEF-4` | Static HTML placeholders (`#llm-model` → `gemini-3.5-flash-lite`) in `index.html` and `extension/options.html`, plus extension/SW harnesses | Phase 4 | `index.html`, `extension/options.html` | `tests/accessibility.test.js`, `tests/extension-package.test.js`, `tests/firefox-extension.test.js`, `tests/pwa-service-worker.test.js` |
| `DEF-5` | Documentation updates (`docs.html`, `README.md`, `PRODUCT_VISION.md`) and rebuilt artifacts (`extension/lib/*`, `sw.js`, `dist/pwa/*`) | Phase 5 | `docs.html`, `README.md`, `PRODUCT_VISION.md`, `extension/lib/*`, `sw.js`, `dist/pwa/*` | `tests/docs-search.test.js`, `tests/pwa-package.test.js`, `tests/pwa-service-worker.test.js` |

---

## TDD Workflow & Harness Rules

1. **Red**: Write or update failing deterministic `Deno.test` assertions for each phase before modifying the corresponding source/doc file.
2. **Green**: Make the smallest clean edit satisfying the tests while keeping existing callers and active non-default presets intact.
3. **Refactor**: Keep copy, labels, and comments succinct; do not add file header comments; do not add `gemini-4-hydrogen` or `claude-sonnet-5-6` to `LEGACY_MODEL_MIGRATIONS`.
4. **Manual Test Execution**: Per Luke's Coding Harness, do **not** run `deno test` or `./test.sh`; report updated test file paths and commands for Luke to run manually.

---

## Ordered Phased TDD Implementation Steps

### Phase 1: Provider Defaults, Preset Order, OpenRouter & Client Migrations (`DEF-1`)
**Target Source**: `src/llm/shader-llm-client.js`
**Target Tests**: `tests/shader-llm-client.test.js`

#### Red — Tests to Write/Update First
- **Happy paths**:
  - Assert `LLM_PROVIDERS.gemini.defaultModel === "gemini-3.5-flash-lite"`, `LLM_PROVIDERS.openai.defaultModel === "gpt-6-luna"`, `LLM_PROVIDERS.anthropic.defaultModel === "claude-haiku-5-5"`, and `LLM_PROVIDERS.custom.defaultModel === "qwen2.5-coder"`.
  - Assert `LLM_PROVIDERS.gemini.hint` references alternate free models `gemini-3.8-flash` and `gemini-4-hydrogen`.
  - Assert `LLM_PROVIDERS[id].models[0].id === LLM_PROVIDERS[id].defaultModel` and exact ordered `[id, tier]` lists:
    - `gemini`: `["gemini-3.5-flash-lite", "free"]`, `["gemini-3.8-flash", "free"]`, `["gemini-4-hydrogen", "free"]`, `["gemini-4-neon", "balanced"]`, `["gemini-4-carbon", "flagship"]`.
    - `openai`: unchanged (`gpt-6-luna` first).
    - `anthropic`: `["claude-haiku-5-5", "low-cost"]`, `["claude-sonnet-5-6", "balanced"]`, `["claude-opus-5-6", "flagship"]`.
    - `custom`: unchanged (`qwen2.5-coder` first).
  - Assert `getModelOptionsForEndpoint("custom", "https://openrouter.ai/api/v1")` (and subdomain `https://api.openrouter.ai/v1`) returns `["google/gemini-3.5-flash-lite", "low-cost"]` first, keeps `["google/gemini-4-hydrogen", "balanced"]`, and includes the remaining OpenRouter presets in order.
  - Assert `buildProviderRequest()` for empty/migrated Gemini config targets `.../models/gemini-3.5-flash-lite:generateContent` and preserves `thinkingConfig.thinkingLevel` gating (since `gemini-3.5-flash-lite` matches `/^gemini-(?:3|4|helium)/i`).
  - Assert `suggestFallbackModels()`:
    - For `gemini` with `"gemini-3.5-flash-lite"` (and `"models/gemini-3.5-flash-lite"`), excludes it and suggests `["gemini-3.8-flash", "gemini-4-hydrogen", "gemini-4-neon", "gemini-4-carbon"]`.
    - For `gemini` with `"gemini-4-hydrogen"`, suggests `"gemini-3.5-flash-lite"` first.
    - For `gemini` with `"gemini-3.5-flash-lite"` current and `"gemini-3.8-flash"` rate-limited in `usageSnapshot`, puts `"gemini-4-hydrogen"` first and `"gemini-3.8-flash"` last.
    - For `anthropic` with `"claude-haiku-5-5"`, excludes it and suggests `["claude-sonnet-5-6", "claude-opus-5-6"]`.
- **Sad / edge paths**:
  - Assert retired IDs migrate to new defaults:
    - `gemini-2.5-flash`, `gemini-2.0-flash`, `gemini-1.5-flash`, `gemini-1.5-pro`, `models/gemini-2.5-flash` → `"gemini-3.5-flash-lite"`.
    - `gpt-4o-mini` → `"gpt-6-luna"`.
    - `claude-3-5-sonnet-latest`, `claude-3-5-sonnet-20241022`, `claude-3-5-sonnet-20240620` → `"claude-haiku-5-5"`.
  - Assert explicit active models are **not** migrated: `gemini-4-hydrogen`, `gemini-3.8-flash`, `models/gemini-4-hydrogen`, `claude-sonnet-5-6`, `claude-opus-5-6`, and custom model IDs pass through unchanged.
  - Assert `models/`, `""`, and non-string `model` values resolve to `"gemini-3.5-flash-lite"` for Gemini, `"claude-haiku-5-5"` for Anthropic, and `"qwen2.5-coder"` for custom.

#### Green — Implementation Changes
- Update `LLM_PROVIDERS.gemini` (`defaultModel`, `models`, `hint`), `LLM_PROVIDERS.anthropic` (`defaultModel`, `models`), `OPENROUTER_MODELS`, and `LEGACY_MODEL_MIGRATIONS` in `src/llm/shader-llm-client.js`.

---

### Phase 2: Storage-Layer Retired-Model Migrations (`DEF-2`)
**Target Source**: `src/extension/webext-api.js`
**Target Tests**: `tests/webext-api.test.js`

#### Red — Tests to Write/Update First
- **Happy paths**:
  - Assert `sanitizeLlmConfig()` migrates retired Gemini IDs (`gemini-2.5-flash`, `gemini-2.0-flash`, `gemini-1.5-flash`, `gemini-1.5-pro`, `models/gemini-2.5-flash`) to `"gemini-3.5-flash-lite"`.
  - Assert `sanitizeLlmConfig()` migrates retired Claude 3.5 Sonnet IDs (`claude-3-5-sonnet-latest`, `claude-3-5-sonnet-20241022`, `claude-3-5-sonnet-20240620`) to `"claude-haiku-5-5"`.
  - Assert `gpt-4o-mini` continues migrating to `"gpt-6-luna"`.
- **Sad / edge paths**:
  - Assert explicit active choices (`gemini-4-hydrogen`, `gemini-3.8-flash`, `gemini-3.5-flash-lite`, `models/gemini-4-hydrogen`, `claude-sonnet-5-6`), custom model IDs, and empty overrides (`""`) are preserved verbatim without migration.

#### Green — Implementation Changes
- Update `LEGACY_MODEL_MIGRATIONS` in `src/extension/webext-api.js` to match `src/llm/shader-llm-client.js` (without adding `gemini-4-hydrogen` or `claude-sonnet-5-6`).

---

### Phase 3: Form Switching, OpenRouter Swap & Rate-Limit CTA Tests (`DEF-3`)
**Target Tests**: `tests/custom-shader-panel.test.js`, `tests/popup-controller.test.js`

#### Red — Tests to Write/Update First
- **Happy paths**:
  - In `tests/custom-shader-panel.test.js`:
    - Assert initial Gemini config sets `modelSelectEl.value === "gemini-3.5-flash-lite"` and `modelEl.value === "gemini-3.5-flash-lite"`.
    - Assert switching `gemini` (`gemini-3.5-flash-lite` or non-default `gemini-3.8-flash`) → `openai` swaps to `gpt-6-luna`, → `anthropic` swaps to `claude-haiku-5-5`, → `custom` swaps to `qwen2.5-coder`.
    - Assert editing `endpointEl` under `custom` to `https://openrouter.ai/api/v1` swaps untouched preset to `google/gemini-3.5-flash-lite`.
    - Assert canonical rate limit on `gemini-3.5-flash-lite` renders fallback buttons for `gemini-3.8-flash` and `gemini-4-hydrogen`, and `createCustomShaderPanel` sets `suggestedModel: "gemini-3.8-flash"`.
    - Assert canonical rate limit when all Gemini presets are exhausted includes `gemini-3.5-flash-lite`, `gemini-3.8-flash`, `gemini-4-hydrogen`, `gemini-4-neon`, and `gemini-4-carbon`.
  - In `tests/popup-controller.test.js`:
    - Update rate-limit `onSetupLlm` test fixture to use `gemini-3.5-flash-lite` and verify routing to `options.html#llm-model-select`.
- **Sad / edge paths**:
  - Assert blank `#llm-model` under `Custom model…` falls back to `gpt-6-luna` on OpenAI and `google/gemini-3.5-flash-lite` on OpenRouter in `readConfig()`.
  - Assert explicitly selecting `gemini-4-hydrogen` or `claude-sonnet-5-6` via `syncForm` selects that preset cleanly without falling back to the default.

#### Green — Implementation Changes
- No additional production changes required beyond Phases 1–2 (`bindLlmConfigForm` and `createCustomShaderPanel` derive defaults and fallbacks from `LLM_PROVIDERS` and `getModelOptionsForEndpoint()`).

---

### Phase 4: Static HTML Placeholders & Extension/SW Harnesses (`DEF-4`)
**Target Source**: `index.html`, `extension/options.html`
**Target Tests**: `tests/accessibility.test.js`, `tests/extension-package.test.js`, `tests/firefox-extension.test.js`, `tests/pwa-service-worker.test.js`

#### Red — Tests to Write/Update First
- **Happy paths**:
  - In `tests/accessibility.test.js`: assert `index.html` matches `/id="llm-model"[^>]*placeholder="gemini-3\.5-flash-lite"/`.
  - In `tests/extension-package.test.js`: assert `extension/options.html` matches `/id="llm-model"[^>]*placeholder="gemini-3\.5-flash-lite"/`.
  - In `tests/firefox-extension.test.js`: update `options.js` harness fixture to `gemini-3.5-flash-lite` and assert usage readout matches `/3 on gemini-3\.5-flash-lite/`.
  - In `tests/pwa-service-worker.test.js`: update Gemini POST bypass URL fixture to `.../models/gemini-3.5-flash-lite:generateContent`.
- **Sad / edge paths**:
  - Confirm existing zero-`.innerHTML` Firefox AMO audit and label associations stay intact.

#### Green — Implementation Changes
- Update `placeholder="gemini-4-hydrogen"` → `placeholder="gemini-3.5-flash-lite"` in `index.html` and `extension/options.html`.

---

### Phase 5: Documentation & Rebuilt Artifacts (`DEF-5`)
**Target Source**: `docs.html`, `README.md`, `PRODUCT_VISION.md`
**Target Artifacts**: `extension/lib/*`, `sw.js`, `dist/pwa/*`
**Target Tests**: `tests/docs-search.test.js`, `tests/pwa-package.test.js`, `tests/pwa-service-worker.test.js`

#### Red — Tests to Write/Update First
- In `tests/docs-search.test.js`: assert `docs.html` `#custom-ai` `data-keywords` includes `"gemini-3.5-flash-lite"` and `"gemini-3.8-flash"`.

#### Green — Implementation Changes
- Update `docs.html` (`#custom-ai` Quick Start, Free Tier note, Supported Providers table, OpenRouter presets, and `data-keywords`).
- Update `README.md` (Custom AI LLM Architecture & Safety default order and Recent Milestones note where appropriate; preserve historical commit description accuracy if quoting the original milestone commit).
- Update `PRODUCT_VISION.md` (BYOK & Local Providers preset order/defaults).
- Run `./build-extension.sh extension` to sync `extension/lib/llm/shader-llm-client.js` and `extension/lib/extension/webext-api.js`.
- Run `./build-pwa.sh` to refresh `sw.js` cache version and `dist/pwa/release-manifest.json`.

---

## Manual Verification Commands (for Luke)

```bash
./test.sh --check tests/shader-llm-client.test.js tests/webext-api.test.js tests/custom-shader-panel.test.js tests/accessibility.test.js tests/extension-package.test.js tests/firefox-extension.test.js tests/popup-controller.test.js tests/pwa-service-worker.test.js tests/pwa-package.test.js tests/docs-search.test.js
```

Full suite:

```bash
./test.sh --check
```
