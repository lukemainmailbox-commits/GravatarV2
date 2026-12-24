# Default Fast-Lite LLM Models Across Providers Plan

## Goal

Change the out-of-the-box default model for every LLM provider and endpoint option in the custom shader generator (Web Live Demo / PWA and Browser Extension) to each provider's fast, lightweight, retry-friendly equivalent of `gemini-3.5-flash-lite`, so new and free-tier users get reliable GLSL generation with headroom for multi-attempt refinement and auto-repair without hitting frequent high-demand or quota failures. Keep all higher-tier models (`gemini-3.8-flash`, `gemini-4-hydrogen`, `gemini-4-neon`, `gemini-4-carbon`, `claude-sonnet-5-6`, `claude-opus-5-6`, `gpt-6-sol`, `gpt-6-astra`, larger local Ollama models, and balanced OpenRouter models) available in the endpoint dropdown so experienced users can switch up at any time.

## Provider Default Model Audit & Target Defaults

All providers keep `LLM_PROVIDERS[id].models[0].id === LLM_PROVIDERS[id].defaultModel` (and `OPENROUTER_MODELS[0].id` as the OpenRouter default).

| Provider / Endpoint | Endpoint URL | Current Default | Target Default (`tier`) | Rationale | Updated Preset List (`id` — `tier` — `label`) |
| --- | --- | --- | --- | --- | --- |
| **Google Gemini API** (`gemini`, Recommended — Free Tier) | `https://generativelanguage.googleapis.com/v1beta` | `gemini-4-hydrogen` | **`gemini-3.5-flash-lite`** (`free`) | Free-tier ultra-fast lite model with higher quota and far fewer high-demand failures than `gemini-4-hydrogen`; produces solid GLSL ES 3.00 and supports multiple refinement/repair attempts out of the box. | 1. `gemini-3.5-flash-lite` (`free` — `gemini-3.5-flash-lite (Default — Ultra-Fast Lite, Free Tier, High Quota)`)<br>2. `gemini-3.8-flash` (`free` — `gemini-3.8-flash (Fast Coding — Free Tier)`)<br>3. `gemini-4-hydrogen` (`free` — `gemini-4-hydrogen (Higher Demand — Free Tier, Lower Quota)`)<br>4. `gemini-4-neon` (`balanced` — `gemini-4-neon (High Intelligence)`)<br>5. `gemini-4-carbon` (`flagship` — `gemini-4-carbon (Frontier Coding & Reasoning)`) |
| **OpenAI** (`openai`) | `https://api.openai.com/v1` | `gpt-6-luna` | **`gpt-6-luna`** (`low-cost`, unchanged) | Already OpenAI's active featherweight / Flash-Lite equivalent (`$0.10`/1M input, `$0.50`/1M output, 1.05M context, generous RPM/TPM, built for high-volume lightweight coding and retries). Note: `gpt-5-nano` and `gpt-5-mini` were retired by OpenAI on Dec 11, 2026 (flagged out of scope as a separate follow-up). | Unchanged (`gpt-6-luna` first, followed by `gpt-5-nano`, `gpt-5-mini`, `gpt-6-sol`, `gpt-6-astra`). |
| **Anthropic Claude** (`anthropic`) | `https://api.anthropic.com/v1/messages` | `claude-sonnet-5-6` | **`claude-haiku-5-5`** (`low-cost`) | Anthropic's fast, lightweight, retry-friendly coding model (`$0.10`/1M input, `$0.50`/1M output — directly matching the Flash-Lite / `gpt-6-luna` tier), allowing multiple shader generation and repair attempts at minimal cost. | 1. `claude-haiku-5-5` (`low-cost` — `claude-haiku-5-5 (Default — Fast, Low-Cost, Retry-Friendly)`)<br>2. `claude-sonnet-5-6` (`balanced` — `claude-sonnet-5-6 (Balanced Speed & Coding)`)<br>3. `claude-opus-5-6` (`flagship` — `claude-opus-5-6 (Heavy Coding & Reasoning)`) |
| **OpenAI-Compatible / Ollama / Local** (`custom`, default) | `http://localhost:11434/v1` | `qwen2.5-coder` | **`qwen2.5-coder`** (`local`, unchanged) | Already the lightweight 7B local coding model (8–16 GB RAM) with fast local inference, good GLSL output, and unlimited retries. Heavier `qwen2.5-coder:14b`, `qwen3-coder:30b`, `deepseek-r1:8b`, and `llama3.1` remain below it. | Unchanged (`qwen2.5-coder` first). |
| **OpenAI-Compatible — OpenRouter** (`custom` + `openrouter.ai` / `*.openrouter.ai`) | `https://openrouter.ai/...` | `google/gemini-4-hydrogen` | **`google/gemini-3.5-flash-lite`** (`low-cost`) | Aligns OpenRouter's out-of-the-box selection with the native Gemini Flash-Lite default while keeping `google/gemini-4-hydrogen` and balanced Claude/OpenAI models selectable. | 1. `google/gemini-3.5-flash-lite` (`low-cost` — `google/gemini-3.5-flash-lite (Default — Ultra-Fast Lite, Retry-Friendly)`)<br>2. `openai/gpt-6-luna` (`low-cost` — `openai/gpt-6-luna (OpenAI — Low-Cost, Retry-Friendly)`)<br>3. `anthropic/claude-haiku-5-5` (`low-cost` — `anthropic/claude-haiku-5-5 (Claude — Low-Cost & Fast)`)<br>4. `qwen/qwen3-coder` (`low-cost` — `qwen/qwen3-coder (Open-Weight Coding — Low-Cost)`)<br>5. `google/gemini-4-hydrogen` (`balanced` — `google/gemini-4-hydrogen (Gemini — Balanced / Higher Demand)`)<br>6. `anthropic/claude-sonnet-5-6` (`balanced` — `anthropic/claude-sonnet-5-6 (Claude — Balanced Coding)`)<br>7. `openai/gpt-6-sol` (`balanced` — `openai/gpt-6-sol (OpenAI — Balanced Coding)`) |

### Updated Provider Hint (`LLM_PROVIDERS.gemini.hint`)

- `"Free Tier prompts/outputs may be used by Google to improve its products and have rate limits. Alternate free models: gemini-3.8-flash or gemini-4-hydrogen."`

## Legacy Migration & Preservation Policy

Update `LEGACY_MODEL_MIGRATIONS` in **both** `src/llm/shader-llm-client.js` and `src/extension/webext-api.js` so retired legacy IDs map to the new fast-lite defaults:

- `gemini`: `"gemini-2.5-flash"`, `"gemini-2.0-flash"`, `"gemini-1.5-flash"`, `"gemini-1.5-pro"` → `"gemini-3.5-flash-lite"`
- `openai`: `"gpt-4o-mini"` → `"gpt-6-luna"` (unchanged)
- `anthropic`: `"claude-3-5-sonnet-latest"`, `"claude-3-5-sonnet-20241022"`, `"claude-3-5-sonnet-20240620"` → `"claude-haiku-5-5"`

> [!IMPORTANT]
> **Do NOT add `gemini-4-hydrogen` or `claude-sonnet-5-6` to `LEGACY_MODEL_MIGRATIONS`.** Both remain active presets in the dropdown. Because `sanitizeLlmConfig()` runs on every `readConfig()`, `saveLlmConfig()`, `loadLlmConfig()`, and `buildProviderRequest()`, force-migrating them would silently overwrite experienced users' choices and prevent selecting or saving `gemini-4-hydrogen` or `claude-sonnet-5-6`.

### Preserved Invariants

- Empty or omitted model fields (`""` or missing) resolve to the new defaults automatically (`gemini-3.5-flash-lite`, `gpt-6-luna`, `claude-haiku-5-5`, `qwen2.5-coder`, and `google/gemini-3.5-flash-lite` for OpenRouter).
- `gemini-3.5-flash-lite` matches `/^gemini-(?:3|4|helium)/i`, retaining `thinkingConfig.thinkingLevel` handling and `models/` prefix stripping.
- `LLM_PROVIDERS[id].models[0].id === LLM_PROVIDERS[id].defaultModel` remains true for all 4 providers.
- `suggestFallbackModels()` continues ranking by `free` → `local` → `low-cost` → `balanced` → `flagship` and deprioritizing models that already recorded `rateLimited > 0` in the current session:
  - When `gemini-3.5-flash-lite` is rate-limited, suggests `gemini-3.8-flash` then `gemini-4-hydrogen` first.
  - When `gemini-4-hydrogen` is rate-limited, suggests `gemini-3.5-flash-lite` first.
  - When `claude-haiku-5-5` is rate-limited, suggests `claude-sonnet-5-6` then `claude-opus-5-6`.

## Scope

### In Scope

- `src/llm/shader-llm-client.js`: update `LLM_PROVIDERS.gemini` (`defaultModel`, `models` order/labels, `hint`), `LLM_PROVIDERS.anthropic` (`defaultModel`, `models` order/labels), `OPENROUTER_MODELS` (`google/gemini-3.5-flash-lite` first, keep `google/gemini-4-hydrogen` as `balanced`), and `LEGACY_MODEL_MIGRATIONS`.
- `src/extension/webext-api.js`: sync `LEGACY_MODEL_MIGRATIONS` for Gemini (`"gemini-3.5-flash-lite"`) and Anthropic (`"claude-haiku-5-5"`).
- `index.html` and `extension/options.html`: update static `#llm-model` fallback placeholder from `gemini-4-hydrogen` to `gemini-3.5-flash-lite`.
- `docs.html`, `README.md`, `PRODUCT_VISION.md`: update default model references, preset ordering notes, OpenRouter default (`google/gemini-3.5-flash-lite`), and `docs.html` `#custom-ai` `data-keywords` (add `gemini-3.5-flash-lite` and `gemini-3.8-flash`).
- Rebuilt artifacts: `extension/lib/*` via `./build-extension.sh extension`, and `sw.js` / `dist/pwa/*` via `./build-pwa.sh`.
- Unit & contract tests: `tests/shader-llm-client.test.js`, `tests/webext-api.test.js`, `tests/custom-shader-panel.test.js`, `tests/accessibility.test.js`, `tests/extension-package.test.js`, `tests/firefox-extension.test.js`, `tests/popup-controller.test.js`, `tests/pwa-service-worker.test.js`, and `tests/docs-search.test.js`.

### Out of Scope

- Changing `isCanonicalRateLimitResponse` or HTTP `503 UNAVAILABLE` high-demand error classification (optional separate follow-up).
- Removing or migrating OpenAI `gpt-5-nano` / `gpt-5-mini` fallback presets (note: OpenAI retired initial GPT-5 models on Dec 11, 2026 — optional separate follow-up).
- Changing shader system prompts (`src/llm/shader-prompt.js`), token budgets, `thinkingLevel` settings, storage boundaries, or dropdown/UI structure.
- Running automated tests during agent execution (Luke runs them manually).

## Key Edge Cases to Handle

- Fresh or empty stored config (`model: ""` or omitted) defaults to `gemini-3.5-flash-lite` (Gemini), `gpt-6-luna` (OpenAI), `claude-haiku-5-5` (Anthropic), `qwen2.5-coder` (local Ollama), and `google/gemini-3.5-flash-lite` (OpenRouter).
- Explicitly saved active models (`gemini-4-hydrogen`, `gemini-3.8-flash`, `claude-sonnet-5-6`, `claude-opus-5-6`, `google/gemini-4-hydrogen`, and custom model IDs) are preserved cleanly across `sanitizeLlmConfig()` and `syncForm()` without being silently overwritten.
- Leading `models/` prefix stripping continues to work (`models/gemini-3.5-flash-lite` → `gemini-3.5-flash-lite`, `models/gemini-4-hydrogen` → `gemini-4-hydrogen`, `models/` → `gemini-3.5-flash-lite`, `models/gemini-2.5-flash` → `gemini-3.5-flash-lite`).
- Switching providers in `bindLlmConfigForm` while any preset of the previous provider is selected swaps cleanly to the new provider's new default (`gemini-3.5-flash-lite` → `openai` → `gpt-6-luna` → `anthropic` → `claude-haiku-5-5` → `custom` → `qwen2.5-coder`), and editing `endpointEl` to `https://openrouter.ai/api/v1` under `custom` swaps an untouched preset to `google/gemini-3.5-flash-lite`.
- Leaving `#llm-model` blank while `Custom model…` is selected falls back to the new endpoint default in `readConfig()`.
- `suggestFallbackModels()` never suggests the currently rate-limited model, recommends `gemini-3.8-flash` then `gemini-4-hydrogen` when `gemini-3.5-flash-lite` is rate-limited, recommends `gemini-3.5-flash-lite` first when `gemini-4-hydrogen` is rate-limited, and recommends `claude-sonnet-5-6` then `claude-opus-5-6` when `claude-haiku-5-5` is rate-limited.

## Ordered Implementation Steps

1. **Update provider defaults, preset ordering/labels, `hint`, `OPENROUTER_MODELS`, and `LEGACY_MODEL_MIGRATIONS` in `src/llm/shader-llm-client.js`**: set `gemini` default to `gemini-3.5-flash-lite`, `anthropic` default to `claude-haiku-5-5`, and `OPENROUTER_MODELS[0]` to `google/gemini-3.5-flash-lite` (keeping `google/gemini-4-hydrogen` as `balanced`), update the Gemini `hint`, and migrate retired legacy IDs to the new defaults without migrating active presets.
2. **Mirror `LEGACY_MODEL_MIGRATIONS` updates in `src/extension/webext-api.js`**: point retired Gemini IDs to `"gemini-3.5-flash-lite"` and retired Claude 3.5 Sonnet IDs to `"claude-haiku-5-5"` while keeping explicit active, custom, and empty overrides intact.
3. **Update static `#llm-model` placeholders in `index.html` and `extension/options.html`**: replace `placeholder="gemini-4-hydrogen"` with `placeholder="gemini-3.5-flash-lite"`.
4. **Update documentation in `docs.html`, `README.md`, and `PRODUCT_VISION.md`**: reflect `gemini-3.5-flash-lite`, `claude-haiku-5-5`, and `google/gemini-3.5-flash-lite` defaults, preset order/notes, and add `gemini-3.5-flash-lite` and `gemini-3.8-flash` to `docs.html` `#custom-ai` `data-keywords`.
5. **Rebuild synced artifacts and update unit/contract tests**: run `./build-extension.sh extension` and `./build-pwa.sh` to refresh `extension/lib/*`, `sw.js`, and `dist/pwa/*`, then update the 9 test files listed below. Do not run tests automatically; Luke runs them manually.

## Files & Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `src/llm/shader-llm-client.js` | Edit | New `gemini-3.5-flash-lite`, `claude-haiku-5-5`, and `google/gemini-3.5-flash-lite` defaults, preset order/labels, Gemini `hint`, and `LEGACY_MODEL_MIGRATIONS` |
| `src/extension/webext-api.js` | Edit | Mirror retired-model migrations to `gemini-3.5-flash-lite` and `claude-haiku-5-5` |
| `index.html` | Edit | Update `#llm-model` placeholder to `gemini-3.5-flash-lite` |
| `extension/options.html` | Edit | Update `#llm-model` placeholder to `gemini-3.5-flash-lite` |
| `docs.html` | Edit | Update default models, preset descriptions, OpenRouter default, and `#custom-ai` `data-keywords` |
| `README.md` | Edit | Update default model summaries and preset ordering notes |
| `PRODUCT_VISION.md` | Edit | Update default model summary |
| `extension/lib/*` | Rebuild | Synced copies via `./build-extension.sh extension` |
| `sw.js`, `dist/pwa/*` | Rebuild | Refreshed precache version and release manifest via `./build-pwa.sh` |
| `tests/shader-llm-client.test.js` | Edit | Update defaults, preset order/tiers, OpenRouter default, `suggestFallbackModels`, migrations, and request URL assertions |
| `tests/webext-api.test.js` | Edit | Update retired-model migration targets and verify explicit active/empty overrides are preserved |
| `tests/custom-shader-panel.test.js` | Edit | Update default selections, provider switching expectations, OpenRouter switch, and fallback button assertions |
| `tests/accessibility.test.js` | Edit | Update `#llm-model` placeholder regex to `gemini-3.5-flash-lite` |
| `tests/extension-package.test.js` | Edit | Update extension `options.html` `#llm-model` placeholder regex to `gemini-3.5-flash-lite` |
| `tests/firefox-extension.test.js` | Edit | Update options harness default fixture and usage assertions to `gemini-3.5-flash-lite` |
| `tests/popup-controller.test.js` | Edit | Update rate-limit fixture defaults to `gemini-3.5-flash-lite` |
| `tests/pwa-service-worker.test.js` | Edit | Update Gemini endpoint URL fixture to `gemini-3.5-flash-lite` |
| `tests/docs-search.test.js` | Edit | Assert `#custom-ai` `data-keywords` includes `gemini-3.5-flash-lite` and `gemini-3.8-flash` |

## Verification

### Automated Tests (run manually by Luke)

```bash
./test.sh --check tests/shader-llm-client.test.js tests/webext-api.test.js tests/custom-shader-panel.test.js tests/accessibility.test.js tests/extension-package.test.js tests/firefox-extension.test.js tests/popup-controller.test.js tests/pwa-service-worker.test.js tests/pwa-package.test.js tests/docs-search.test.js
```

Full suite:

```bash
./test.sh --check
```

### Manual Browser Checks

1. **Web Live Demo (`index.html#custom`)**: open **LLM Setup** with no saved model and confirm `#llm-model-select` defaults to `gemini-3.5-flash-lite`; switch through OpenAI (`gpt-6-luna`), Anthropic (`claude-haiku-5-5`), Ollama (`qwen2.5-coder`), and `https://openrouter.ai/api/v1` under `custom` (`google/gemini-3.5-flash-lite`).
2. **Extension Options (`extension/options.html#llm-setup`)**: verify `#llm-model-select` defaults to `gemini-3.5-flash-lite` on a fresh config, verify manually selecting `gemini-4-hydrogen` or `claude-sonnet-5-6` and reloading persists that choice without migrating it back, and verify static fallback placeholder reads `gemini-3.5-flash-lite`.
3. **Live Generation Check**: with a free Google AI Studio API key on the default `gemini-3.5-flash-lite`, run **Test Connection** and generate a custom avatar (including multi-attempt refinement/repair) and confirm reliable completion without high-demand failures.
