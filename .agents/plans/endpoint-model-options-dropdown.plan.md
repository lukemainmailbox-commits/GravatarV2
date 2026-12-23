# Endpoint-Specific BYOK Model Options Dropdown Plan

## Goal

Add an endpoint-specific Model dropdown (`#llm-model-select`) to both the Web Live Demo (`index.html`) and Browser Extension Options (`extension/options.html`) featuring curated **free and low-cost, retry-friendly BYOK options** (since a single avatar generation with refinement and up to 2 auto-repairs can consume ~2–5 API calls) alongside balanced/flagship tiers and a `Custom model…` override input. Track per-session LLM requests strictly in memory and use **canonical API rate-limit / usage-limit responses** (never arbitrary local caps) as the sole signal to prompt users to switch to a lower-cost or alternate model.

## Curated BYOK Model Presets (Verified Active Dec 2026)

Extend `LlmModelOption` to `{ id: string, label: string, tier: LlmModelTier }` where `LlmModelTier = "free" | "local" | "low-cost" | "balanced" | "flagship"`. Store preset lists in `LLM_PROVIDERS[id].models`, and export `CUSTOM_MODEL_OPTION_VALUE = "__custom__"`, `getModelOptionsForEndpoint(providerId, endpointUrl = "")`, and `suggestFallbackModels(providerId, currentModel, endpointUrl = "", usageSnapshot = null)` from `src/llm/shader-llm-client.js`:

| Provider / Endpoint | Endpoint URL Pattern | Curated Dropdown Options (`id` — `tier` — `label`) |
| --- | --- | --- |
| **Google Gemini API** (`gemini`, Recommended — Free Tier) | `https://generativelanguage.googleapis.com/v1beta` | `gemini-4-hydrogen` (`free` — `gemini-4-hydrogen (Default — Free Tier)`), `gemini-3.8-flash` (`free` — `gemini-3.8-flash (Fast Coding — Free Tier)`), `gemini-3.5-flash-lite` (`free` — `gemini-3.5-flash-lite (Ultra-Fast Lite — Free Tier, High Quota)`), `gemini-4-neon` (`balanced` — `gemini-4-neon (High Intelligence)`), `gemini-4-carbon` (`flagship` — `gemini-4-carbon (Frontier Coding & Reasoning)`) |
| **OpenAI** (`openai`) | `https://api.openai.com/v1` | `gpt-6-luna` (`low-cost` — `gpt-6-luna (Default — Low-Cost, Retry-Friendly)`), `gpt-5-nano` (`low-cost` — `gpt-5-nano (Ultra-Low-Cost Fallback)`), `gpt-5-mini` (`low-cost` — `gpt-5-mini (Low-Cost Balanced Coding)`), `gpt-6-sol` (`balanced` — `gpt-6-sol (Balanced Coding Workhorse)`), `gpt-6-astra` (`flagship` — `gpt-6-astra (Flagship Reasoning & Coding)`) |
| **Anthropic Claude** (`anthropic`) | `https://api.anthropic.com/v1/messages` | `claude-sonnet-5-6` (`balanced` — `claude-sonnet-5-6 (Default — Balanced Speed & Coding)`), `claude-haiku-5-5` (`low-cost` — `claude-haiku-5-5 (Low-Cost — Fast & Retry-Friendly)`), `claude-opus-5-6` (`flagship` — `claude-opus-5-6 (Heavy Coding & Reasoning)`) |
| **OpenAI-Compatible / Ollama / Local** (`custom`, default) | `http://localhost:11434/v1` (Ollama), `http://localhost:1234/v1` (LM Studio), or generic custom proxy | `qwen2.5-coder` (`local` — `qwen2.5-coder (Default — Free Local Coding, 8–16 GB RAM)`), `qwen2.5-coder:14b` (`local` — `qwen2.5-coder:14b (Stronger Local Coding, 16–24 GB RAM)`), `qwen3-coder:30b` (`local` — `qwen3-coder:30b (Frontier Local Coding, 24–32 GB+ RAM)`), `deepseek-r1:8b` (`local` — `deepseek-r1:8b (Local Reasoning & Debugging)`), `llama3.1` (`local` — `llama3.1 (General-Purpose Local Fallback)`) |
| **OpenAI-Compatible — OpenRouter** (`custom` + OpenRouter endpoint) | `https://openrouter.ai/...` (`hostname === "openrouter.ai"` or `*.openrouter.ai`) | `google/gemini-4-hydrogen` (`low-cost` — `google/gemini-4-hydrogen (Gemini — Low-Cost / Balanced)`), `openai/gpt-6-luna` (`low-cost` — `openai/gpt-6-luna (OpenAI — Low-Cost, Retry-Friendly)`), `anthropic/claude-haiku-5-5` (`low-cost` — `anthropic/claude-haiku-5-5 (Claude — Low-Cost & Fast)`), `qwen/qwen3-coder` (`low-cost` — `qwen/qwen3-coder (Open-Weight Coding — Low-Cost)`), `anthropic/claude-sonnet-5-6` (`balanced` — `anthropic/claude-sonnet-5-6 (Claude — Balanced Coding)`), `openai/gpt-6-sol` (`balanced` — `openai/gpt-6-sol (OpenAI — Balanced Coding)`) |
| **All providers/endpoints** | Final dropdown option | `value="__custom__"` — `Custom model…` (reveals `#llm-model-custom-row` / `#llm-model` text input) |

### Compatibility & Security Notes
- All Gemini presets match `/^gemini-(?:3|4|helium)/i` so `thinkingConfig.thinkingLevel` handling applies automatically.
- All 5 OpenAI presets (`gpt-6-luna`, `gpt-5-nano`, `gpt-5-mini`, `gpt-6-sol`, `gpt-6-astra`) match `/^(?:o[134]|gpt-5|gpt-6)/i` so `max_completion_tokens` is sent and `temperature` is omitted automatically.
- Zero `.innerHTML =` usage anywhere — dropdown `<option>` elements, usage status text, and rate-limit alert banners are built strictly with `doc.createElement()`, `textContent`, `setAttribute()`, and `replaceChildren()` (with `textContent = ""` fallback for minimal mocks and Firefox AMO compliance).

## Per-Session In-Memory Request Usage Tracking

- Export `createLlmSessionUsageTracker()`, `getSessionLlmUsage()`, and `resetSessionLlmUsage()` from `src/llm/shader-llm-client.js`, backed strictly by an in-memory `Map` — zero `localStorage`, `storage.local`, or `storage.sync` writes (resets automatically on page reload or extension service-worker restart).
- Track per-`(provider, model)` entry (`LlmModelSessionUsage`):
  - `provider`, `model`
  - `requests` (actual HTTP requests executed: Stage 1 refine, Stage 2 generate, static repair, GPU repair, connection test)
  - `succeeded`, `rateLimited`
  - `lastStatus` (`"ok" | "rate_limited" | "error"`)
  - `lastLimitReason`, `retryAfterSeconds`, `lastRequestAt`
- Snapshot (`LlmSessionUsageSnapshot`):
  - `totalRequests` (sum across all models in the session)
  - `byModel` (array of `LlmModelSessionUsage` entries)
  - `lastRateLimited` (`{ provider, model, reason, retryAfterSeconds, at } | null`)
- Record each actual HTTP attempt in `executeLlmRequest()` via an injectable `usageTracker` parameter (defaulting to the module's in-memory session tracker) so tests stay 100% deterministic without shared-state bleed.
- In the browser extension, `extension/background.js` owns the in-memory tracker for background LLM calls, exposes a `GET_LLM_SESSION_USAGE` runtime message, and attaches lightweight `sessionUsage`, `limitReached`, and `retryAfterSeconds` fields on `GENERATE_CUSTOM_SHADER`, `REPAIR_CUSTOM_SHADER`, and `TEST_LLM_CONNECTION` responses so `popup.html` and `options.html` stay in sync without touching persistent storage.

## Canonical API Rate-Limit / Usage-Limit Signaling & Fallback Suggestions

- **Canonical signal only**: never trigger switch-model prompts from a local heuristic request threshold; session usage counts are purely informational until the API itself signals a rate, quota, credit, or overload limit.
- Detect canonical API limit responses in `executeLlmRequest()`:
  - HTTP `429` (all providers), HTTP `529` (Anthropic overloaded), HTTP `402` (OpenRouter / proxy credit limit).
  - Structured provider error bodies (even on non-429 statuses):
    - Gemini: `data.error.status === "RESOURCE_EXHAUSTED"`
    - OpenAI / OpenRouter: `data.error.code === "rate_limit_exceeded" || data.error.code === "insufficient_quota"` or `data.error.type === "insufficient_quota"`
    - Anthropic: `data.error.type === "rate_limit_error" || data.error.type === "overloaded_error"`
  - Parse numeric `Retry-After` response header into `retryAfterSeconds` (seconds, or `null` when absent/unparseable).
  - Return `{ ok: false, code: "RATE_LIMIT", limitReached: true, retryAfterSeconds, error, provider, model }` (preserving backward compatibility with existing `code: "RATE_LIMIT"` checks).
- Export `suggestFallbackModels(providerId, currentModel, endpointUrl = "", usageSnapshot = null)`:
  - Filters `getModelOptionsForEndpoint(providerId, endpointUrl)` to exclude `currentModel`.
  - Deprioritizes models that already recorded `rateLimited > 0` in the current session.
  - Sorts by cost/retry-friendliness tier (`free` → `local` → `low-cost` → `balanced` → `flagship`) so free and low-cost alternatives are always recommended first.

## Model-Switching Prompts & UI Flow

### In `bindLlmConfigForm` (`src/custom-shader-panel.js`)
- Add optional `usageEl` (`#llm-usage-status`, `role="status" aria-live="polite"`) displaying concise per-session request counts for the selected model and session total (e.g., `"Session requests: 0 (each avatar generation uses ~2–5 requests with refinement & auto-repair)."` or `"Session requests: 3 on gemini-4-hydrogen (4 total this session)."`).
- Add optional `limitBannerEl` (`#llm-rate-limit-banner`, `role="alert"`, `hidden` by default), rendered safely with DOM APIs (zero `.innerHTML =`):
  - Shown **only** when the currently selected `(provider, model)` has received a canonical API rate-limit / usage-limit response in this session (or when `testConnectionFn` returns `RATE_LIMIT`).
  - Displays the canonical API limit message (plus optional `retryAfterSeconds` and session request count) and renders one-click button(s) for up to 2 suggested lower-cost/alternate models (e.g., `Switch to gemini-3.8-flash`, `Switch to gemini-3.5-flash-lite`). Clicking a suggestion immediately switches `#llm-model-select` and `#llm-model`, clears the banner if the new model is not rate-limited, and emits `onChange(readConfig())`.
  - When all presets on the current provider have been rate-limited, suggests switching provider (e.g., local Ollama) or entering a custom model.
- Expose `syncUsage(usageSnapshot)` on `LlmConfigFormHandle` so `index.html` and `extension/options.js` can refresh the usage readout and limit banner after generation, repair, and connection-test calls.

### In `createCustomShaderPanel` (`src/custom-shader-panel.js`)
- When `requestGenerate` or `requestRepair` returns `code === "RATE_LIMIT"` (or `limitReached === true`), surface a clear error/status prompt naming the rate-limited model, session request count (when available), and top suggested alternate model, and **reveal `setupLlmBtn`** with contextual label `"Switch Model in LLM Setup"` (even though an LLM is already configured).
- Pass `{ reason: "rate_limit", suggestedModel }` to `onSetupLlm`:
  - `index.html`: expands `#custom-llm-details`, refreshes `llmForm.syncUsage(getSessionLlmUsage())`, and focuses `#llm-model-select`.
  - `extension/popup-controller.js`: opens `options.html#llm-model-select` (which loads in-memory usage via `GET_LLM_SESSION_USAGE` from `background.js`, renders `#llm-rate-limit-banner`, and focuses `#llm-model-select`).
- Clear the rate-limit CTA state when the user switches models or completes a successful generation.

### CSS (`styles/site.css`, `extension/popup.css`)
- Add minimal accessible `.llm-limit-banner` styles (high-contrast warning colors, `[hidden]` suppression, and `@media (forced-colors: active)` border/text support).
- Add `.control-row[hidden] { display: none; }` in `extension/popup.css` so the `hidden` attribute properly hides flex `.control-row` rows (`styles/site.css` already defines `[hidden] { display: none !important; }`).

## Scope

### In Scope
- `src/llm/shader-llm-client.js`: `LlmModelTier` / `LlmModelOption` / `LlmModelSessionUsage` / `LlmSessionUsageSnapshot` typedefs, `models` on `LLM_PROVIDERS`, `CUSTOM_MODEL_OPTION_VALUE`, `getModelOptionsForEndpoint()`, `suggestFallbackModels()`, `createLlmSessionUsageTracker()`, `getSessionLlmUsage()`, `resetSessionLlmUsage()`, canonical API rate-limit / quota / overload detection + `Retry-After` parsing in `executeLlmRequest()`, and injectable `usageTracker`.
- `src/custom-shader-panel.js`: extend `LlmConfigFormOptions` / `LlmConfigFormHandle` (`modelSelectEl`, `modelCustomRowEl`, `usageEl`, `limitBannerEl`, `syncUsage()`), safe DOM rendering, smart preset/custom switching, `Custom model…` toggle/focus, one-click fallback switch buttons, and rate-limit CTA prompting (`{ reason: "rate_limit", suggestedModel }`) in `createCustomShaderPanel`.
- `extension/background.js`: attach `sessionUsage` / `limitReached` / `retryAfterSeconds` on generation, repair, and connection-test responses; expose `GET_LLM_SESSION_USAGE`.
- `src/extension/popup-controller.js`: route rate-limit `onSetupLlm` to `options.html#llm-model-select`.
- `index.html`, `styles/site.css`: `#llm-model-select`, `#llm-model-custom-row`, `#llm-usage-status`, `#llm-rate-limit-banner`, `llmForm.syncUsage(...)` calls, `onSetupLlm` focus to `#llm-model-select`, and accessible `.llm-limit-banner` styles.
- `extension/options.html`, `extension/options.js`, `extension/popup.css`: matching markup, `GET_LLM_SESSION_USAGE` hydration, `#llm-model-select` hash focus, `.llm-limit-banner` styles, and `.control-row[hidden] { display: none; }`.
- `docs.html`, `README.md`, `PRODUCT_VISION.md`: document curated low-cost/free model presets, `Custom model…`, per-session in-memory usage tracking, and canonical rate-limit model switching.
- Rebuilt artifacts: `extension/lib/*` via `./build-extension.sh extension`, and `sw.js` / `dist/pwa/*` via `./build-pwa.sh`.
- Unit & contract tests: `tests/shader-llm-client.test.js`, `tests/custom-shader-panel.test.js`, `tests/popup-controller.test.js`, `tests/accessibility.test.js`, `tests/extension-package.test.js`, `tests/firefox-extension.test.js`, and `tests/src-jsdoc-contract.test.js`.

### Out of Scope
- Persistent cross-session usage history (`localStorage`, `storage.local`, or `storage.sync`).
- Token billing / USD cost calculators.
- Arbitrary client-side hard-coded request-count blocking thresholds (API responses remain the canonical limit signal).
- Live network model-list fetching (`/v1/models` or `/api/tags`).
- Adding new top-level provider enum values beyond `gemini`, `openai`, `anthropic`, and `custom`.
- Modifying shader prompts, storage boundaries, or credential handling.
- Running automated tests during agent execution (Luke runs them manually).

## Key Edge Cases to Handle
- Switching provider when a non-default *preset* of the previous provider was selected (e.g., `gemini-3.8-flash` → `openai`) swaps cleanly to the new default (`gpt-6-luna`), instead of leaving `gemini-3.8-flash` stuck on OpenAI.
- Switching provider when a user-typed *custom* model was entered (not in the previous provider's preset list) preserves that custom model under `Custom model…`.
- Editing `endpointEl` under `custom` to/from `https://openrouter.ai/api/v1` refreshes the dropdown options and swaps untouched presets without flickering or clobbering user-typed custom models.
- Malformed or empty `endpointUrl` or unknown `providerId` passed to `getModelOptionsForEndpoint` falls back gracefully without throwing.
- Loading a saved non-preset model via `syncForm` (e.g., `gpt-4.1-mini` or `gemma-3-27b-it`) selects `Custom model…` and reveals `#llm-model-custom-row` with the saved value intact.
- Leaving `#llm-model` blank while `Custom model…` is selected falls back to the endpoint's default model in `readConfig()`.
- Non-429 canonical limit payloads (`529`, `402`, Gemini `RESOURCE_EXHAUSTED`, OpenAI `insufficient_quota`, Anthropic `rate_limit_error` / `overloaded_error`) are classified as `RATE_LIMIT` with `limitReached: true`.
- Missing, non-numeric, or HTTP-date `Retry-After` headers resolve `retryAfterSeconds` to `null` without throwing.
- A high session request count with zero API limit responses must **never** trigger `#llm-rate-limit-banner` or the `"Switch Model in LLM Setup"` CTA.
- All presets on a provider already rate-limited → banner gracefully suggests switching provider (e.g., local Ollama) or entering a custom model instead of rendering broken buttons.
- `bindLlmConfigForm` works cleanly when `modelSelectEl`, `modelCustomRowEl`, `usageEl`, or `limitBannerEl` is `null`/omitted or lacks `replaceChildren`.
- `destroy()` removes the `modelSelectEl` `change` listener and any dynamically attached suggestion-button listeners.

## Ordered Implementation Steps

1. **Add model preset registry, tiers, and resolvers in `src/llm/shader-llm-client.js`**: define `LlmModelTier` and `LlmModelOption` typedefs, attach tiered `models` arrays (including low-cost retry-friendly OpenAI/Anthropic/Gemini/OpenRouter/local options) to `LLM_PROVIDERS`, and export `CUSTOM_MODEL_OPTION_VALUE`, `getModelOptionsForEndpoint()`, and `suggestFallbackModels()`.
2. **Add per-session in-memory usage tracking and canonical limit detection in `src/llm/shader-llm-client.js`**: export `createLlmSessionUsageTracker()`, `getSessionLlmUsage()`, and `resetSessionLlmUsage()`; record actual HTTP attempts in `executeLlmRequest()` via an injectable `usageTracker`; detect HTTP `429`/`529`/`402` and provider error codes (`RESOURCE_EXHAUSTED`, `rate_limit_exceeded`, `insufficient_quota`, `rate_limit_error`, `overloaded_error`), parse numeric `Retry-After`, and return `limitReached: true`, `retryAfterSeconds`, `provider`, and `model`.
3. **Extend `bindLlmConfigForm` in `src/custom-shader-panel.js`**: add optional `modelSelectEl`, `modelCustomRowEl`, `usageEl`, `limitBannerEl`, and `syncUsage()`; build `<option>` elements and limit-banner switch buttons safely with DOM APIs (zero `.innerHTML =`); refresh options on provider/endpoint changes while preserving custom typed models; show `#llm-rate-limit-banner` strictly on canonical rate-limit records for the selected model; clean up all listeners in `destroy()`.
4. **Update `createCustomShaderPanel`, `extension/background.js`, and `src/extension/popup-controller.js`**: surface contextual rate-limit prompts naming the rate-limited model, session request count, and suggested alternate; reveal `setupLlmBtn` with `"Switch Model in LLM Setup"` passing `{ reason: "rate_limit", suggestedModel }`; clear CTA state on model switch or successful generation; attach `sessionUsage` / `limitReached` / `retryAfterSeconds` on background responses and expose `GET_LLM_SESSION_USAGE`; route popup rate-limit setup click to `options.html#llm-model-select`.
5. **Wire Web Live Demo (`index.html`, `styles/site.css`) and Extension Options (`extension/options.html`, `extension/options.js`, `extension/popup.css`)**: add `#llm-model-select`, `#llm-model-custom-row`, `#llm-usage-status`, and `#llm-rate-limit-banner`; wire `syncUsage()` after generation/repair/test calls (and `GET_LLM_SESSION_USAGE` on `options.js` load); focus `#llm-model-select` on `#llm-model-select` hash / rate-limit setup click; add `.llm-limit-banner` and `.control-row[hidden] { display: none; }` styles.
6. **Update documentation (`docs.html`, `README.md`, `PRODUCT_VISION.md`), rebuild artifacts, and update tests**: document tiered low-cost/free presets, `Custom model…`, per-session in-memory usage tracking, and canonical rate-limit model switching; run `./build-extension.sh extension` and `./build-pwa.sh`; update unit and contract tests listed below. Do not run tests automatically; Luke runs them manually.

## Files & Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `src/llm/shader-llm-client.js` | Edit | Tiered `models`, `CUSTOM_MODEL_OPTION_VALUE`, `getModelOptionsForEndpoint()`, `suggestFallbackModels()`, in-memory session usage tracker, canonical rate-limit/quota detection & `Retry-After` parsing |
| `src/custom-shader-panel.js` | Edit | Optional `modelSelectEl`, `modelCustomRowEl`, `usageEl`, `limitBannerEl`, `syncUsage()`, safe DOM rendering, smart switching, and rate-limit CTA prompting in `createCustomShaderPanel` |
| `extension/background.js` | Edit | Attach `sessionUsage` / `limitReached` / `retryAfterSeconds` to LLM responses; expose `GET_LLM_SESSION_USAGE` |
| `src/extension/popup-controller.js` | Edit | Route rate-limit `onSetupLlm` to `options.html#llm-model-select` |
| `index.html` | Edit | Add `#llm-model-select`, `#llm-model-custom-row`, `#llm-usage-status`, `#llm-rate-limit-banner`, `syncUsage()` wiring, and rate-limit focus to `#llm-model-select` |
| `styles/site.css` | Edit | Minimal accessible `.llm-limit-banner` styles with `forced-colors` support |
| `extension/options.html` | Edit | Matching `#llm-model-select`, `#llm-model-custom-row`, `#llm-usage-status`, and `#llm-rate-limit-banner` markup |
| `extension/options.js` | Edit | Wire new elements, hydrate usage via `GET_LLM_SESSION_USAGE`, sync after tests, handle `#llm-model-select` hash focus |
| `extension/popup.css` | Edit | Add `.control-row[hidden] { display: none; }` and minimal accessible `.llm-limit-banner` styles |
| `docs.html` | Edit | Document tiered low-cost/free presets, `Custom model…`, session usage tracking, and rate-limit model switching |
| `README.md` | Edit | Summarize endpoint-specific dropdown presets and canonical rate-limit switching |
| `PRODUCT_VISION.md` | Edit | Update Custom AI provider/model & session usage summary |
| `extension/lib/*` | Rebuild | Synced copies via `./build-extension.sh extension` |
| `sw.js`, `dist/pwa/*` | Rebuild | Refreshed precache version and release manifest via `./build-pwa.sh` |
| `tests/shader-llm-client.test.js` | Edit | Test tiered presets, OpenRouter/malformed URLs, `suggestFallbackModels()`, in-memory usage tracking, and canonical limit detection |
| `tests/custom-shader-panel.test.js` | Edit | Test dropdown rendering, preset vs. custom switching, `usageEl`, `limitBannerEl`, one-click switching, rate-limit CTA, `syncForm`/`readConfig`/`destroy` |
| `tests/popup-controller.test.js` | Edit | Test rate-limit `onSetupLlm` routing to `options.html#llm-model-select` |
| `tests/accessibility.test.js` | Edit | Verify `#llm-model-select`, `#llm-model-custom-row`, `#llm-usage-status`, `#llm-rate-limit-banner`, and `.llm-limit-banner` styles |
| `tests/extension-package.test.js` | Edit | Verify extension options markup, `.control-row[hidden]`, and `.llm-limit-banner` |
| `tests/firefox-extension.test.js` | Edit | Verify `options.js` populates `#llm-model-select`, handles `GET_LLM_SESSION_USAGE`, and uses zero `.innerHTML` |
| `tests/src-jsdoc-contract.test.js` | Edit | Cover new typedefs and exports |

## Verification

### Automated Tests (run manually by Luke)

```bash
./test.sh --check tests/shader-llm-client.test.js tests/custom-shader-panel.test.js tests/popup-controller.test.js tests/accessibility.test.js tests/extension-package.test.js tests/firefox-extension.test.js tests/src-jsdoc-contract.test.js tests/docs-search.test.js tests/pwa-package.test.js tests/pwa-service-worker.test.js
```

Full suite:

```bash
./test.sh --check
```

### Manual Browser Checks
1. **Web Live Demo (`index.html#custom`)**: open **LLM Setup**, confirm `#llm-model-select` defaults to `gemini-4-hydrogen` with free/low-cost labels and `Custom model…` (custom row hidden); switch through OpenAI (`gpt-6-luna`, `gpt-5-nano`, `gpt-5-mini`, `gpt-6-sol`, `gpt-6-astra`), Anthropic (`claude-sonnet-5-6`, `claude-haiku-5-5`, `claude-opus-5-6`), and Ollama; paste `https://openrouter.ai/api/v1` under `custom` and confirm OpenRouter models appear; run a connection test or generation and verify `#llm-usage-status` increments in memory (and resets on reload); trigger a canonical 429/quota response and confirm `#llm-rate-limit-banner` + `"Switch Model in LLM Setup"` appear with one-click fallback buttons.
2. **Extension Options (`extension/options.html#llm-setup`) & Popup**: verify `.control-row[hidden]` hides the custom row cleanly, reloading with a saved non-preset model auto-selects `Custom model…`, rate-limit CTA in the popup opens `options.html#llm-model-select` with background session usage loaded via `GET_LLM_SESSION_USAGE`, and clicking a suggested fallback button switches the model immediately.
3. **Keyboard & Screen Reader Check**: verify `<label for="llm-model-select">Model</label>` and `<label for="llm-model">Custom Model ID</label>` announce cleanly, `#llm-usage-status` uses `role="status"` politely, `#llm-rate-limit-banner` uses `role="alert"`, focus outlines stay visible (`#fde047`), and tab order stays natural when rows toggle.
