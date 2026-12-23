# LLM Default Models, Endpoints, and BYOK Setup UI Review — TDD Implementation Plan

> Specification / natural language plan: [llm-default-models-endpoints-and-setup-ui-review.plan.md](./llm-default-models-endpoints-and-setup-ui-review.plan.md)

## Goal

Implement [llm-default-models-endpoints-and-setup-ui-review.plan.md](./llm-default-models-endpoints-and-setup-ui-review.plan.md) using strict **Red → Green → Refactor** TDD so default LLM models, endpoints, Gemini/OpenAI compatibility rules, BYOK setup guides, documentation, and packaged artifacts are updated cleanly with zero retired or broken defaults.

## Scope

### In Scope

- `src/llm/shader-llm-client.js`: updated `LLM_PROVIDERS` defaults and metadata (`setupSteps`, `keyUrl`, `keyLinkLabel`, `hint`), retired-model migrations, `models/` prefix stripping, gated Gemini `thinkingConfig.thinkingLevel`, raised `maxOutputTokens` budgets, `part.thought === true` filtering, actionable `MAX_TOKENS` error, OpenAI `max_completion_tokens` and reasoning-safe `temperature` omission, and neutral missing-API-key error copy.
- `src/extension/webext-api.js`: matching retired-model migrations in `sanitizeLlmConfig`.
- `src/custom-shader-panel.js`: DOM-safe `guideEl` rendering and reactive `onChange` callback in `bindLlmConfigForm`, plus updated unconfigured BYOK copy in `createCustomShaderPanel`.
- `index.html`, `styles/site.css`: corrected `"below"` directional copy, updated `<summary>`, `<option>`, static placeholders, `#llm-provider-guide` wiring, `onChange` sync with `customPanel`, and accessible `.llm-guide` styles.
- `extension/options.html`, `extension/options.js`, `extension/popup.html`, `extension/popup.css`: updated `<option>`, static placeholders, `#llm-provider-guide` wiring, popup CTA/unconfigured copy, and accessible `.llm-guide` styles.
- `docs.html`, `README.md`, `PRODUCT_VISION.md`: Free Google Gemini BYOK quickstart, provider/model table, free-tier privacy & rate-limit disclosure, and Ollama setup instructions.
- Rebuilt artifacts: `extension/lib/*`, `sw.js`, `dist/pwa/*`.
- Deterministic unit tests covering every changed behavior.

### Out of Scope

- Migrating Gemini from `v1beta:generateContent` to the Interactions API.
- Adding new LLM providers or OAuth sign-in flows.
- Editing shader system prompts (`src/llm/shader-prompt.js`).
- Changing credential storage boundaries (`storage.local` vs. tab memory) or JSON export exclusions.
- Running automated tests during agent execution (Luke runs them manually).

---

## Requirements Traceability Matrix

| ID | Requirement / Behavior | TDD Phase | Source File(s) | Target Test File(s) |
| --- | --- | --- | --- | --- |
| `LLM-1` | Updated `LLM_PROVIDERS` defaults (`gemini-4-hydrogen`, `gpt-6-luna`, `claude-sonnet-5-6`, `qwen2.5-coder`), enriched setup metadata (`setupSteps`, `keyUrl`, `keyLinkLabel`, `hint`), and legacy retired-model auto-migration (preserving intentional active choices like `gemini-3.5-flash-lite`, `gemini-3.8-flash`, and custom models) | Phase 1 | `src/llm/shader-llm-client.js`, `src/extension/webext-api.js` | `tests/shader-llm-client.test.js`, `tests/webext-api.test.js` |
| `LLM-2` | Gemini thinking-model & endpoint compatibility: leading `models/` stripping, gated `thinkingConfig.thinkingLevel` (`LOW` for connection test & Stage 1, `MEDIUM` for Stage 2 on Gemini 3/4/Helium only, omitted on `gemini-2.x`/`gemma-*`), raised `maxOutputTokens` budgets (`256` test / `2048` Gemini Stage 1 / `8192` Stage 2), `part.thought === true` filtering, actionable `MAX_TOKENS` empty-response message, and neutral missing-key error message | Phase 2 | `src/llm/shader-llm-client.js` | `tests/shader-llm-client.test.js` |
| `LLM-3` | OpenAI modern Chat Completions compatibility: `max_completion_tokens` for `provider === "openai"`, reasoning-safe `temperature` omission on `o1`/`o3`/`o4`/`gpt-5*`/`gpt-6*` while preserving `temperature` on non-reasoning OpenAI models (`gpt-4.1*`, `gpt-4o*`) and keeping `max_tokens` + `temperature` on `custom`/Ollama | Phase 3 | `src/llm/shader-llm-client.js` | `tests/shader-llm-client.test.js` |
| `LLM-4` | Dynamic, DOM-safe provider setup guide (`guideEl`, zero `.innerHTML =`) and reactive `onChange` callback in `bindLlmConfigForm`, plus updated unconfigured BYOK copy in `createCustomShaderPanel` | Phase 4 | `src/custom-shader-panel.js` | `tests/custom-shader-panel.test.js` |
| `LLM-5` | Web Live Demo (`index.html`, `styles/site.css`) & Extension UI (`extension/options.html`, `extension/options.js`, `extension/popup.html`, `extension/popup.css`) updates — corrected `"below"` status text, updated placeholders & provider label, `#llm-provider-guide` wiring, `onChange` live sync in `index.html`, and WCAG/reflow/no-`innerHTML` compliance | Phase 5 | `index.html`, `styles/site.css`, `extension/options.html`, `extension/options.js`, `extension/popup.html`, `extension/popup.css` | `tests/accessibility.test.js`, `tests/firefox-extension.test.js`, `tests/popup-controller.test.js` |
| `LLM-6` | Documentation updates (`docs.html`, `README.md`, `PRODUCT_VISION.md`) and docs search keyword coverage | Phase 6 | `docs.html`, `README.md`, `PRODUCT_VISION.md` | `tests/docs-search.test.js` |
| `LLM-7` | Synced extension/PWA build artifacts (`extension/lib/*`, `sw.js`, `dist/pwa/*`), JSDoc contract, Firefox AMO audit, and PWA audit | Phase 7 | `extension/lib/*`, `sw.js`, `dist/pwa/*` | `tests/src-jsdoc-contract.test.js`, `tests/firefox-extension.test.js`, `tests/pwa-package.test.js`, `tests/pwa-service-worker.test.js`, `tests/extension-package.test.js` |

---

## TDD Workflow & Harness Rules

1. **Red**: Write failing deterministic `Deno.test` assertions for each phase before modifying the corresponding source file.
2. **Green**: Make the smallest clean edit satisfying the tests while preserving backward compatibility for intentional user configurations.
3. **Refactor**: Keep code, metadata, and UI copy succinct with zero file header comments and zero `.innerHTML =` assignments; keep JSDoc typedefs and exports synced with `tests/src-jsdoc-contract.test.js`.
4. **Manual Test Execution**: Per Luke's Coding Harness, do **not** run `deno test` or `./test.sh`; report the updated test file paths and commands for Luke to run manually.

---

## Ordered Phased TDD Implementation Steps

### Phase 1: Provider Defaults, Setup Metadata & Legacy Migrations (`LLM-1`)
**Target Source**: `src/llm/shader-llm-client.js`, `src/extension/webext-api.js`
**Target Tests**: `tests/shader-llm-client.test.js`, `tests/webext-api.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `LLM_PROVIDERS` default models and endpoints:
    - `gemini`: `https://generativelanguage.googleapis.com/v1beta`, `gemini-4-hydrogen`, `label` includes `"Recommended"` and `"Free Tier"`, `keyUrl === "https://aistudio.google.com/app/apikey"`, non-empty `setupSteps`, `keyLinkLabel`, and `hint`.
    - `openai`: `https://api.openai.com/v1`, `gpt-6-luna`, `keyUrl === "https://platform.openai.com/api-keys"`.
    - `anthropic`: `https://api.anthropic.com/v1/messages`, `claude-sonnet-5-6`, `keyUrl === "https://console.anthropic.com/settings/keys"`.
    - `custom`: `http://localhost:11434/v1`, `qwen2.5-coder`, `keyUrl === "https://ollama.com/library/qwen2.5-coder"`.
  - Assert `sanitizeLlmConfig` in both `src/llm/shader-llm-client.js` and `src/extension/webext-api.js` migrates:
    - Gemini retired IDs (`gemini-2.5-flash`, `gemini-2.0-flash`, `gemini-1.5-flash`, `gemini-1.5-pro`) → `gemini-4-hydrogen`.
    - OpenAI deprecated `gpt-4o-mini` → `gpt-6-luna`.
    - Anthropic retired Claude 3.5 Sonnet IDs (`claude-3-5-sonnet-latest`, `claude-3-5-sonnet-20241022`, `claude-3-5-sonnet-20240620`) → `claude-sonnet-5-6`.
- **Sad / edge paths**:
  - Assert explicit active Gemini choices (`gemini-3.5-flash-lite`, `gemini-3.8-flash`) are **not** overwritten by migration.
  - Assert explicit non-default `custom` models (e.g. `llama3.1`, `mistral`, `my-fine-tune`) are **not** force-migrated.
  - Assert empty/missing/non-string `model` falls back to provider default in `shader-llm-client.js` (and stays empty for storage layer override semantics in `webext-api.js`).

#### Green — Implementation Changes
- Update `LLM_PROVIDERS` and `LlmProviderMeta` typedef in `src/llm/shader-llm-client.js`.
- Add a clean legacy-model migration map in `sanitizeLlmConfig` in both `src/llm/shader-llm-client.js` and `src/extension/webext-api.js`.

---

### Phase 2: Gemini Thinking-Model & Endpoint Compatibility (`LLM-2`)
**Target Source**: `src/llm/shader-llm-client.js`
**Target Tests**: `tests/shader-llm-client.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `buildProviderRequest` strips a leading `models/` prefix from Gemini model IDs (`models/gemini-4-hydrogen` → `.../models/gemini-4-hydrogen:generateContent`, never `models%2F`).
  - Assert `buildProviderRequest` emits `generationConfig.thinkingConfig.thinkingLevel` when `thinkingLevel` is supplied for Gemini 3/4/Helium models (`gemini-4-hydrogen`, `gemini-3.8-flash`, `gemini-helium`).
  - Assert `testLlmConnection()` sends `maxOutputTokens: 256` and `thinkingConfig.thinkingLevel: "LOW"` for Gemini.
  - Assert `refineShaderPrompt()` sends `maxOutputTokens: 2048` and `thinkingConfig.thinkingLevel: "LOW"` for Gemini, and preserves `maxTokens: 1024` for non-Gemini providers.
  - Assert `generateShader()` Stage 2 (and repair calls) sends `maxOutputTokens: 8192` and `thinkingConfig.thinkingLevel: "MEDIUM"` for Gemini.
  - Assert `extractTextFromProviderResponse("gemini", ...)` filters out `{ thought: true, text: "..." }` parts and returns only visible response text.
- **Sad / edge paths**:
  - Assert `thinkingConfig` is **omitted** for non-3/4/Helium Gemini-provider models (e.g. `gemma-3-27b-it` or legacy `gemini-2.x` IDs passed via custom override).
  - Assert a Gemini response containing only `{ thought: true }` parts returns `EMPTY_RESPONSE`.
  - Assert a Gemini response with empty text and `finishReason: "MAX_TOKENS"` returns `code: "EMPTY_RESPONSE"` with an actionable message mentioning output/thinking token limits.
  - Assert missing API key throws `CONFIG_ERROR` with neutral copy (`"Add one in LLM Setup."`, not `"Setup & Privacy"`).

#### Green — Implementation Changes
- Update `ProviderRequestOptions` typedef, `sanitizeLlmConfig` / `buildProviderRequest`, `extractTextFromProviderResponse`, `executeLlmRequest`, `refineShaderPrompt`, `generateShader`, and `testLlmConnection` in `src/llm/shader-llm-client.js`.

---

### Phase 3: OpenAI Modern Chat Completions Compatibility (`LLM-3`)
**Target Source**: `src/llm/shader-llm-client.js`
**Target Tests**: `tests/shader-llm-client.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `provider === "openai"` payloads send `max_completion_tokens` (and do **not** send `max_tokens`).
  - Assert reasoning-family OpenAI models (`gpt-6-luna`, `gpt-5-mini`, `o1`, `o3-mini`, `o4-mini`) omit `temperature`.
  - Assert non-reasoning OpenAI models (`gpt-4.1-mini`, `gpt-4o`) still include `temperature`.
- **Sad / edge paths**:
  - Assert `provider === "custom"` (Ollama / OpenAI-compatible proxy) still sends `max_tokens` and `temperature` unchanged so local servers remain broadly compatible.
  - Assert `refineShaderPrompt()` and `generateShader()` tests for OpenAI verify `max_completion_tokens` (`1024` Stage 1 / `8192` Stage 2) and omitted `temperature` on `gpt-6-luna`.

#### Green — Implementation Changes
- Update the OpenAI branch of `buildProviderRequest` in `src/llm/shader-llm-client.js` to emit `max_completion_tokens` for `provider === "openai"` and omit `temperature` when the model matches `/^(?:o[134]|gpt-5|gpt-6)/i`.

---

### Phase 4: Shared Dynamic Setup Guide & Reactive Form Binding (`LLM-4`)
**Target Source**: `src/custom-shader-panel.js`
**Target Tests**: `tests/custom-shader-panel.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `bindLlmConfigForm` initial values reflect `gemini-4-hydrogen`, `gpt-6-luna`, `claude-sonnet-5-6`, and `qwen2.5-coder` when switching untouched providers.
  - Assert passing `guideEl` renders safe DOM child elements (no `.innerHTML` usage) showing:
    - Provider `setupSteps` as an ordered list (`<ol>` / `<li>`).
    - Clickable link (`<a>`) with `href === meta.keyUrl`, `target="_blank"`, and `rel="noopener noreferrer"`.
    - Provider `hint` text (including Free Tier / rate-limit guidance for Gemini and `OLLAMA_ORIGINS` / `qwen2.5-coder` guidance for Ollama).
  - Assert switching `providerEl` updates `guideEl` content immediately.
  - Assert `onChange(config)` fires on provider change, endpoint/model/apiKey input, and clear-key click.
  - Assert `createCustomShaderPanel` default unconfigured strings mention free Google Gemini BYOK or local Ollama.
- **Sad / edge paths**:
  - Assert `guideEl` being `null` or minimal mock (without `replaceChildren`) does not throw.
  - Assert custom non-default endpoint/model edits still survive provider switches.
  - Assert `destroy()` removes all added input/change listeners so `onChange` no longer fires.

#### Green — Implementation Changes
- Extend `LlmConfigFormOptions` JSDoc typedef and `bindLlmConfigForm` in `src/custom-shader-panel.js` with `guideEl` rendering via `createElement` / `textContent` / `setAttribute` and `onChange` notifications.
- Update `createCustomShaderPanel` default `unconfiguredIdleText` and `unconfiguredErrorText`.

---

### Phase 5: Web Live Demo & Extension Setup UI (`LLM-5`)
**Target Source**: `index.html`, `styles/site.css`, `extension/options.html`, `extension/options.js`, `extension/popup.html`, `extension/popup.css`
**Target Tests**: `tests/accessibility.test.js`, `tests/firefox-extension.test.js`, `tests/popup-controller.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `index.html` contains:
    - `<summary>LLM Setup (Free Gemini BYOK / Local Ollama)</summary>`
    - `<option value="gemini">Google Gemini API (Recommended — Free Tier)</option>`
    - `placeholder="gemini-4-hydrogen"` and `placeholder="Enter Google Gemini API key"`
    - `#llm-provider-guide` inside `#custom-llm-details`
    - Corrected directional copy (`"Expand LLM Setup below..."`, no `"Expand LLM Setup above"`)
    - `bindLlmConfigForm` wired with `guideEl` and `onChange` updating `customPanel`
  - Assert `extension/options.html` contains updated `<option value="gemini">`, `placeholder="gemini-4-hydrogen"`, `placeholder="Enter Google Gemini API key"`, and `#llm-provider-guide`.
  - Assert `extension/options.js` passes `guideEl` into `bindLlmConfigForm`.
  - Assert `extension/popup.html` `#custom-setup-llm-btn` and default unconfigured status copy reference free Gemini BYOK / Ollama.
  - Assert `tests/firefox-extension.test.js` and `tests/popup-controller.test.js` fixtures use updated defaults (`gpt-6-luna`, `gemini-4-hydrogen`).
- **Sad / edge paths**:
  - Assert no `.innerHTML =` exists anywhere in extension JS (Firefox AMO audit compliance).
  - Assert `.llm-guide` rules preserve reflow/contrast and `forced-colors` support.

#### Green — Implementation Changes
- Update `index.html`, `styles/site.css`, `extension/options.html`, `extension/options.js`, `extension/popup.html`, and `extension/popup.css`.

---

### Phase 6: Documentation Updates (`LLM-6`)
**Target Source**: `docs.html`, `README.md`, `PRODUCT_VISION.md`
**Target Tests**: `tests/docs-search.test.js`

#### Red — Tests to Write First
- Confirm `docs.html#custom-ai` retains searchable `data-keywords` covering `gemini`, `byok`, `free`, `ollama`, `qwen2.5-coder`, `openai`, `anthropic`, `claude`, `glsl`, and `repair`.
- Verify any external links in `docs.html` use `target="_blank" rel="noopener noreferrer"`.

#### Green — Implementation Changes
- Update `docs.html` (`#custom-ai`) with **Quick Start: Free Google Gemini BYOK**, the **Supported Providers & Default Models** table, Gemini Free Tier privacy & rate-limit notice, and `ollama pull qwen2.5-coder` + `OLLAMA_ORIGINS` instructions.
- Update `README.md` and `PRODUCT_VISION.md` to reflect `gemini-4-hydrogen`, `gpt-6-luna`, `claude-sonnet-5-6`, `qwen2.5-coder`, and auto-migration rules.

---

### Phase 7: Artifact Sync & Contract Verification (`LLM-7`)
**Target Artifacts**: `extension/lib/*`, `sw.js`, `dist/pwa/*`
**Target Tests**: `tests/src-jsdoc-contract.test.js`, `tests/pwa-service-worker.test.js`, `tests/pwa-package.test.js`, `tests/extension-package.test.js`, `tests/firefox-extension.test.js`

#### Red / Update — Tests to Update
- Update Gemini URL fixture in `tests/pwa-service-worker.test.js` to `gemini-4-hydrogen:generateContent`.
- Verify `tests/src-jsdoc-contract.test.js` covers any added typedefs or exports in `src/llm/shader-llm-client.js` and `src/custom-shader-panel.js`.

#### Green — Rebuild Steps
- Run `./build-extension.sh extension` to sync `extension/lib/llm/shader-llm-client.js`, `extension/lib/extension/webext-api.js`, and `extension/lib/custom-shader-panel.js` (keeping `extension/page-bridge.js` isolated from `src/llm/*`).
- Run `./build-pwa.sh` to refresh `sw.js` cache version and `dist/pwa/release-manifest.json`.

---

## Manual Verification Commands (for Luke)

```bash
./test.sh --check tests/shader-llm-client.test.js tests/webext-api.test.js tests/custom-shader-panel.test.js tests/accessibility.test.js tests/pwa-service-worker.test.js tests/pwa-package.test.js tests/extension-package.test.js tests/firefox-extension.test.js tests/src-jsdoc-contract.test.js tests/popup-controller.test.js tests/docs-search.test.js
```

Full suite:

```bash
./test.sh --check
```
