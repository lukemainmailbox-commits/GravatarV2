# Endpoint-Specific BYOK Model Options Dropdown — TDD Implementation Plan

> Specification / natural language plan: [endpoint-model-options-dropdown.plan.md](./endpoint-model-options-dropdown.plan.md)

## Goal

Implement [endpoint-model-options-dropdown.plan.md](./endpoint-model-options-dropdown.plan.md) using strict **Red → Green → Refactor** TDD so both the Web Live Demo and Browser Extension Options expose curated, tiered (free / local / low-cost / balanced / flagship) endpoint-specific model dropdowns, per-session in-memory request tracking, and canonical API rate-limit model-switching prompts with zero `.innerHTML` usage.

## Scope

### In Scope
- `src/llm/shader-llm-client.js`: `LlmModelTier`, `LlmModelOption`, `LlmModelSessionUsage`, and `LlmSessionUsageSnapshot` typedefs; tiered `models` on `LLM_PROVIDERS`; `CUSTOM_MODEL_OPTION_VALUE`, `getModelOptionsForEndpoint()`, `suggestFallbackModels()`, `createLlmSessionUsageTracker()`, `getSessionLlmUsage()`, `resetSessionLlmUsage()`; canonical API rate-limit / quota / overload detection + numeric `Retry-After` parsing; and injectable `usageTracker` in `executeLlmRequest()`.
- `src/custom-shader-panel.js`: optional `modelSelectEl`, `modelCustomRowEl`, `usageEl`, `limitBannerEl`, and `syncUsage()` in `bindLlmConfigForm`; safe DOM rendering; smart preset/custom switching; one-click fallback model buttons; and rate-limit CTA prompting in `createCustomShaderPanel`.
- `extension/background.js`: attach `sessionUsage`, `limitReached`, and `retryAfterSeconds` on LLM responses; expose `GET_LLM_SESSION_USAGE`.
- `src/extension/popup-controller.js`: route rate-limit `onSetupLlm` to `options.html#llm-model-select`.
- `index.html`, `styles/site.css`, `extension/options.html`, `extension/options.js`, `extension/popup.css`: matching UI controls, live usage sync, `#llm-model-select` hash focus, `.llm-limit-banner` styles, and `.control-row[hidden] { display: none; }`.
- `docs.html`, `README.md`, `PRODUCT_VISION.md`: document tiered presets, `Custom model…`, in-memory session usage tracking, and canonical rate-limit switching.
- Rebuilt artifacts: `extension/lib/*`, `sw.js`, `dist/pwa/*`.
- Deterministic unit and contract tests covering every added behavior and edge case.

### Out of Scope
- Persistent cross-session usage history (`localStorage`, `storage.local`, or `storage.sync`).
- Token billing / USD cost calculators.
- Arbitrary client-side hard-coded request-count blocking thresholds.
- Live network model-list fetching (`/v1/models` or `/api/tags`).
- Adding new top-level provider enum values beyond `gemini`, `openai`, `anthropic`, and `custom`.
- Modifying shader prompts, storage boundaries, or credential handling.
- Running automated tests during agent execution (Luke runs them manually).

---

## Requirements Traceability Matrix

| ID | Requirement / Behavior | TDD Phase | Source File(s) | Target Test File(s) |
| --- | --- | --- | --- | --- |
| `MOD-1` | Tiered provider/endpoint model preset registry (`LLM_PROVIDERS[id].models` with `tier`), `CUSTOM_MODEL_OPTION_VALUE`, `getModelOptionsForEndpoint()`, and `suggestFallbackModels()` with OpenRouter detection and safe fallbacks | Phase 1 | `src/llm/shader-llm-client.js` | `tests/shader-llm-client.test.js`, `tests/src-jsdoc-contract.test.js` |
| `MOD-2` | Per-session in-memory usage tracker (`createLlmSessionUsageTracker`, `getSessionLlmUsage`, `resetSessionLlmUsage`), injectable `usageTracker`, and canonical API limit detection (HTTP `429`/`529`/`402`, structured error bodies, numeric `Retry-After`) | Phase 2 | `src/llm/shader-llm-client.js` | `tests/shader-llm-client.test.js`, `tests/src-jsdoc-contract.test.js` |
| `MOD-3` | Shared `bindLlmConfigForm` dropdown rendering (no `.innerHTML`), smart provider/endpoint switching, `Custom model…` reveal & focus, `usageEl`, `limitBannerEl` with one-click fallback buttons, `syncUsage()`, `syncForm`/`readConfig`/`destroy` | Phase 3 | `src/custom-shader-panel.js` | `tests/custom-shader-panel.test.js`, `tests/src-jsdoc-contract.test.js` |
| `MOD-4` | Rate-limit prompting in `createCustomShaderPanel` (`"Switch Model in LLM Setup"` CTA even when configured, `{ reason: "rate_limit", suggestedModel }`), `extension/background.js` `sessionUsage` + `GET_LLM_SESSION_USAGE`, and `popup-controller.js` routing to `options.html#llm-model-select` | Phase 4 | `src/custom-shader-panel.js`, `extension/background.js`, `src/extension/popup-controller.js` | `tests/custom-shader-panel.test.js`, `tests/popup-controller.test.js` |
| `MOD-5` | Web Live Demo (`index.html`, `styles/site.css`) & Extension Options (`extension/options.html`, `extension/options.js`, `extension/popup.css`) wiring, WCAG 2.2 AA labels/live regions, `.llm-limit-banner`, `.control-row[hidden]`, and Firefox AMO no-`.innerHTML` compliance | Phase 5 | `index.html`, `styles/site.css`, `extension/options.html`, `extension/options.js`, `extension/popup.css` | `tests/accessibility.test.js`, `tests/extension-package.test.js`, `tests/firefox-extension.test.js` |
| `MOD-6` | Documentation updates (`docs.html`, `README.md`, `PRODUCT_VISION.md`) and rebuilt artifacts (`./build-extension.sh extension`, `./build-pwa.sh`) | Phase 6 | `docs.html`, `README.md`, `PRODUCT_VISION.md`, `extension/lib/*`, `sw.js`, `dist/pwa/*` | `tests/docs-search.test.js`, `tests/pwa-package.test.js`, `tests/pwa-service-worker.test.js` |

---

## TDD Workflow & Harness Rules

1. **Red**: Write failing deterministic `Deno.test` assertions for each phase before modifying the corresponding source file.
2. **Green**: Make the smallest clean edit satisfying the tests while keeping existing callers backward compatible.
3. **Refactor**: Keep code, labels, and copy succinct with zero file header comments and zero `.innerHTML =` assignments; keep JSDoc typedefs and exports synced with `tests/src-jsdoc-contract.test.js`.
4. **Manual Test Execution**: Per Luke's Coding Harness, do **not** run `deno test` or `./test.sh`; report updated test file paths and commands for Luke to run manually.

---

## Ordered Phased TDD Implementation Steps

### Phase 1: Tiered Endpoint Model Registry & Fallback Suggestions (`MOD-1`)
**Target Source**: `src/llm/shader-llm-client.js`
**Target Tests**: `tests/shader-llm-client.test.js`, `tests/src-jsdoc-contract.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `CUSTOM_MODEL_OPTION_VALUE === "__custom__"`.
  - Assert `LLM_PROVIDERS[id].models` starts with `defaultModel` and includes expected `id` + `tier`:
    - `gemini`: `gemini-4-hydrogen` (`free`), `gemini-3.8-flash` (`free`), `gemini-3.5-flash-lite` (`free`), `gemini-4-neon` (`balanced`), `gemini-4-carbon` (`flagship`).
    - `openai`: `gpt-6-luna` (`low-cost`), `gpt-5-nano` (`low-cost`), `gpt-5-mini` (`low-cost`), `gpt-6-sol` (`balanced`), `gpt-6-astra` (`flagship`).
    - `anthropic`: `claude-sonnet-5-6` (`balanced`), `claude-haiku-5-5` (`low-cost`), `claude-opus-5-6` (`flagship`).
    - `custom`: `qwen2.5-coder` (`local`), `qwen2.5-coder:14b` (`local`), `qwen3-coder:30b` (`local`), `deepseek-r1:8b` (`local`), `llama3.1` (`local`).
  - Assert `getModelOptionsForEndpoint("custom", "https://openrouter.ai/api/v1")` (and subdomain `https://api.openrouter.ai/v1`) returns `google/gemini-4-hydrogen` (`low-cost`), `openai/gpt-6-luna` (`low-cost`), `anthropic/claude-haiku-5-5` (`low-cost`), `qwen/qwen3-coder` (`low-cost`), `anthropic/claude-sonnet-5-6` (`balanced`), `openai/gpt-6-sol` (`balanced`).
  - Assert compatibility invariants: every Gemini preset matches `/^gemini-(?:3|4|helium)/i` and every OpenAI preset matches `/^(?:o[134]|gpt-5|gpt-6)/i`.
  - Assert `suggestFallbackModels(providerId, currentModel, endpointUrl, usageSnapshot)` excludes `currentModel`, ranks `free` → `local` → `low-cost` → `balanced` → `flagship`, and deprioritizes models with `rateLimited > 0` in `usageSnapshot`.
- **Sad / edge paths**:
  - Assert malformed/empty/null `endpointUrl` and unknown `providerId` fall back cleanly without throwing.
  - Assert returned options never contain `CUSTOM_MODEL_OPTION_VALUE`.
  - Assert `suggestFallbackModels` handles `null` or empty `usageSnapshot` without throwing.

#### Green — Implementation Changes
- Add `LlmModelTier` and `LlmModelOption` typedefs, attach frozen `models` arrays to `LLM_PROVIDERS`, define internal `OPENROUTER_MODELS`, and export `CUSTOM_MODEL_OPTION_VALUE`, `getModelOptionsForEndpoint()`, and `suggestFallbackModels()`.

---

### Phase 2: In-Memory Session Usage Tracker & Canonical Limit Detection (`MOD-2`)
**Target Source**: `src/llm/shader-llm-client.js`
**Target Tests**: `tests/shader-llm-client.test.js`, `tests/src-jsdoc-contract.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `createLlmSessionUsageTracker()` tracks `requests`, `succeeded`, `rateLimited`, `lastStatus`, `lastLimitReason`, `retryAfterSeconds`, `lastRequestAt`, `totalRequests`, `byModel`, and `lastRateLimited` strictly in memory.
  - Assert `getSessionLlmUsage()` reflects calls recorded against the default module tracker and `resetSessionLlmUsage()` clears it cleanly.
  - Assert HTTP `429` with `Retry-After: 30` returns `{ ok: false, code: "RATE_LIMIT", limitReached: true, retryAfterSeconds: 30, provider, model }` and updates tracker state.
  - Assert canonical non-429 signals return `code: "RATE_LIMIT"` and `limitReached: true`:
    - HTTP `529` (Anthropic overloaded)
    - HTTP `402` (OpenRouter / proxy credit limit)
    - Gemini `data.error.status === "RESOURCE_EXHAUSTED"`
    - OpenAI / OpenRouter `data.error.code === "rate_limit_exceeded"` / `"insufficient_quota"` and `data.error.type === "insufficient_quota"`
    - Anthropic `data.error.type === "rate_limit_error"` / `"overloaded_error"`
- **Sad / edge paths**:
  - Assert missing, non-numeric, negative, or HTTP-date `Retry-After` headers resolve `retryAfterSeconds` to `null` without throwing.
  - Assert high `requests` count with HTTP `200` responses never sets `lastRateLimited` or `limitReached`.
  - Assert regular HTTP `500` / `401` errors increment `requests` with `lastStatus: "error"` and do not set `rateLimited`.
  - Assert injectable `usageTracker` keeps tests isolated from module-level state.

#### Green — Implementation Changes
- Add `LlmModelSessionUsage` and `LlmSessionUsageSnapshot` typedefs, `createLlmSessionUsageTracker()`, `getSessionLlmUsage()`, and `resetSessionLlmUsage()`.
- Update `executeLlmRequest()` (and propagate optional `usageTracker` in `refineShaderPrompt`, `generateShader`, `testLlmConnection`) to detect canonical rate/quota/overload responses, parse numeric `Retry-After`, record attempts, and return `limitReached: true`, `retryAfterSeconds`, `provider`, and `model`.

---

### Phase 3: Shared `bindLlmConfigForm` Dropdown, Usage Readout & Limit Banner (`MOD-3`)
**Target Source**: `src/custom-shader-panel.js`
**Target Tests**: `tests/custom-shader-panel.test.js`, `tests/src-jsdoc-contract.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `modelSelectEl` renders safe DOM `<option>` children (no `.innerHTML =`) matching endpoint presets plus final `Custom model…` (`value === CUSTOM_MODEL_OPTION_VALUE`).
  - Assert selecting a preset updates `modelEl.value`, keeps `modelCustomRowEl.hidden === true`, and emits `onChange`.
  - Assert selecting `Custom model…` reveals `modelCustomRowEl`, focuses `modelEl`, and emits `onChange`.
  - Assert switching provider while a *non-default preset* is selected (`gemini-3.8-flash` → `openai`) swaps cleanly to `gpt-6-luna`.
  - Assert editing `endpointEl` under `custom` to/from `https://openrouter.ai/api/v1` refreshes `modelSelectEl` options and swaps untouched presets cleanly.
  - Assert `syncForm` matches saved presets cleanly and selects `Custom model…` with `modelCustomRowEl.hidden = false` for non-preset models (e.g. `gpt-4.1-mini`).
  - Assert `syncUsage(snapshot)` updates `usageEl` text with selected model count and session total, keeps `limitBannerEl.hidden === true` when no canonical limit occurred, and reveals `limitBannerEl` (safe DOM, zero `.innerHTML`) with up to 2 one-click fallback model buttons when the currently selected model is rate-limited.
  - Assert clicking a fallback button switches `modelSelectEl` + `modelEl`, hides `limitBannerEl` (when the target model is not rate-limited), and emits `onChange`.
- **Sad / edge paths**:
  - Assert user-typed custom model survives provider switches under `Custom model…`.
  - Assert blank `#llm-model` with `Custom model…` falls back to endpoint default in `readConfig()`.
  - Assert high session request count without a canonical rate-limit response never shows `limitBannerEl`.
  - Assert all presets rate-limited renders provider-switch / custom-model guidance instead of broken buttons.
  - Assert `null`/omitted elements and minimal mocks without `replaceChildren` do not throw.
  - Assert `destroy()` removes `modelSelectEl` and dynamic banner button listeners.

#### Green — Implementation Changes
- Extend `LlmConfigFormOptions` (`modelSelectEl`, `modelCustomRowEl`, `usageEl`, `limitBannerEl`) and `LlmConfigFormHandle` (`syncUsage`) in `src/custom-shader-panel.js`.
- Add safe DOM helpers for `<option>` rendering, usage readout formatting, and rate-limit banner rendering with cleanup tracking.

---

### Phase 4: Rate-Limit Prompting Across Panel, Background Worker & Popup (`MOD-4`)
**Target Source**: `src/custom-shader-panel.js`, `extension/background.js`, `src/extension/popup-controller.js`
**Target Tests**: `tests/custom-shader-panel.test.js`, `tests/popup-controller.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `createCustomShaderPanel` receiving `{ ok: false, code: "RATE_LIMIT", limitReached: true, provider, model, sessionUsage }` from `requestGenerate` or `requestRepair`:
    - Displays error/status message naming the rate-limited model, session request count, and top suggested alternate model.
    - Reveals `setupLlmBtn` with text `"Switch Model in LLM Setup"` even when `isLlmConfigured(llmConfig)` is `true`.
    - Passes `{ reason: "rate_limit", suggestedModel }` to `onSetupLlm` on click.
  - Assert switching models or completing a successful generation clears the `"Switch Model in LLM Setup"` CTA state and restores default `setupLlmBtn` behavior.
  - Assert `popup-controller.js` opens `options.html#llm-model-select` when `onSetupLlm` is invoked with `{ reason: "rate_limit" }`.
- **Sad / edge paths**:
  - Assert ordinary non-rate-limit errors (`HTTP_ERROR`, `NETWORK`) do not flip `setupLlmBtn` into `"Switch Model in LLM Setup"`.
  - Assert missing `sessionUsage` in a rate-limit response still shows a clear prompt without throwing.

#### Green — Implementation Changes
- Update `createCustomShaderPanel` rate-limit handling and CTA reset lifecycle.
- Update `extension/background.js` to attach `sessionUsage`, `limitReached`, and `retryAfterSeconds` on responses and handle `GET_LLM_SESSION_USAGE`.
- Update `src/extension/popup-controller.js` `onSetupLlm` to open `options.html#llm-model-select` on `reason === "rate_limit"`.

---

### Phase 5: Web Live Demo & Extension Options UI (`MOD-5`)
**Target Source**: `index.html`, `styles/site.css`, `extension/options.html`, `extension/options.js`, `extension/popup.css`
**Target Tests**: `tests/accessibility.test.js`, `tests/extension-package.test.js`, `tests/firefox-extension.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `index.html` includes `#llm-model-select`, `#llm-model-custom-row` (`hidden`), `#llm-usage-status` (`role="status"`), `#llm-rate-limit-banner` (`role="alert"`, `hidden`), passes them to `bindLlmConfigForm`, refreshes `llmForm.syncUsage(getSessionLlmUsage())`, and focuses `#llm-model-select` on rate-limit `onSetupLlm`.
  - Assert `extension/options.html` includes matching markup and `extension/popup.css` defines `.control-row[hidden] { display: none; }` and `.llm-limit-banner` (including `forced-colors`).
  - Assert `styles/site.css` defines `.llm-limit-banner` (including `forced-colors`).
  - Assert `tests/firefox-extension.test.js` harness includes the new IDs, verifies `#llm-model-select` population, `GET_LLM_SESSION_USAGE` hydration, `#llm-model-select` hash focus, and zero `.innerHTML`.
- **Sad / edge paths**:
  - Assert every `<input>`, `<select>`, and `<textarea>` across all pages has an associated label.
  - Assert zero `.innerHTML =` exists anywhere in extension JS (Firefox AMO audit compliance).

#### Green — Implementation Changes
- Update `index.html`, `styles/site.css`, `extension/options.html`, `extension/options.js`, and `extension/popup.css`.

---

### Phase 6: Documentation & Rebuilt Artifacts (`MOD-6`)
**Target Source**: `docs.html`, `README.md`, `PRODUCT_VISION.md`
**Target Artifacts**: `extension/lib/*`, `sw.js`, `dist/pwa/*`
**Target Tests**: `tests/docs-search.test.js`, `tests/pwa-package.test.js`, `tests/pwa-service-worker.test.js`

#### Green — Documentation & Rebuild Steps
- Update `docs.html` (`#custom-ai`), `README.md`, and `PRODUCT_VISION.md` to document tiered low-cost/free presets (including OpenRouter), `Custom model…`, per-session in-memory usage tracking, and canonical rate-limit model switching.
- Ensure `docs.html` `#custom-ai` `data-keywords` includes `openrouter`, `qwen3-coder`, `deepseek-r1`, `claude-haiku`, `claude-opus`, `gpt-5-nano`, `gpt-5-mini`, `gpt-6-sol`, `gpt-6-astra`, `rate limit`, and `usage`.
- Run `./build-extension.sh extension` to sync `extension/lib/llm/shader-llm-client.js`, `extension/lib/custom-shader-panel.js`, and `extension/lib/extension/popup-controller.js`.
- Run `./build-pwa.sh` to refresh `sw.js` cache version and `dist/pwa/release-manifest.json`.

---

## Manual Verification Commands (for Luke)

```bash
./test.sh --check tests/shader-llm-client.test.js tests/custom-shader-panel.test.js tests/popup-controller.test.js tests/accessibility.test.js tests/extension-package.test.js tests/firefox-extension.test.js tests/src-jsdoc-contract.test.js tests/docs-search.test.js tests/pwa-package.test.js tests/pwa-service-worker.test.js
```

Full suite:

```bash
./test.sh --check
```
