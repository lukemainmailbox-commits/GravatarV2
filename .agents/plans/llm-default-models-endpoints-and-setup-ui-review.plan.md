# LLM Default Models, Endpoints, and BYOK Setup UI Review Plan

## Goal

Update the default LLM models, endpoints, request-compatibility handling, and user-facing BYOK setup instructions across the web live demo, browser extension, and documentation so users start out of the box with Google's latest recommended free-tier BYOK model (`gemini-4-hydrogen`) and zero retired or broken defaults across all providers.

## Audit Findings (Current State vs. Recommended State — Verified Dec 2026)

### A. Provider Defaults, Endpoints & API Compatibility (`src/llm/shader-llm-client.js`, `src/extension/webext-api.js`)

| Provider | Current Endpoint | Current Model | Audit Status | Recommended Default | Migration / Compatibility Action |
| --- | --- | --- | --- | --- | --- |
| `gemini` (Default) | `https://generativelanguage.googleapis.com/v1beta` | `gemini-3.5-flash-lite` | Endpoint valid (`:generateContent` + `x-goog-api-key`); `gemini-3.5-flash-lite` is positioned for minimal-thinking bulk extraction, not GLSL coding | `gemini-4-hydrogen` (Free Tier BYOK via Google AI Studio, official Quickstart default; users may also opt into `gemini-3.8-flash` or `gemini-3.5-flash-lite`) | Auto-migrate retired `gemini-2.5-flash`, `gemini-2.0-flash`, `gemini-1.5-flash`, `gemini-1.5-pro` → `gemini-4-hydrogen` (preserve explicit `gemini-3.5-flash-lite` / `gemini-3.8-flash`); strip accidental leading `models/` prefix; fix thinking-token `maxOutputTokens` & `thinkingLevel` handling; filter `part.thought === true` parts |
| `openai` | `https://api.openai.com/v1` | `gpt-4o-mini` | `gpt-4o-mini` is **deprecated** (shutdown Jan 14, 2027); `max_tokens` deprecated in favor of `max_completion_tokens` | `gpt-6-luna` (OpenAI's official `gpt-4o-mini` deprecation replacement) | Auto-migrate `gpt-4o-mini` → `gpt-6-luna`; send `max_completion_tokens` for `provider === "openai"`; omit `temperature` on reasoning-family OpenAI models (`^(?:o[134]|gpt-5|gpt-6)`) while keeping `temperature` for non-reasoning OpenAI models (`gpt-4.1*`, `gpt-4o*`) |
| `anthropic` | `https://api.anthropic.com/v1/messages` | `claude-3-5-sonnet-latest` | **Retired** Oct 28, 2025 — returns `404 not_found_error` today | `claude-sonnet-5-6` | Auto-migrate retired `claude-3-5-sonnet-latest`, `claude-3-5-sonnet-20241022`, `claude-3-5-sonnet-20240620` → `claude-sonnet-5-6`; keep endpoint and headers (`x-api-key`, `anthropic-version: "2023-06-01"`, `anthropic-dangerous-direct-browser-access: "true"`) |
| `custom` | `http://localhost:11434/v1` | `llama3.1` | Endpoint valid; `llama3.1` is generalist and weaker at GLSL ES 3.00 syntax | `qwen2.5-coder` (Ollama's recommended default coding model) | Update default for fresh/empty configs; do **not** force-migrate explicitly saved custom models; keep `max_tokens` + `temperature` for broad OpenAI-compatible/Ollama proxy support |

### B. Critical Gemini Thinking-Model Compatibility Findings

A model-string-only change to `gemini-4-hydrogen` would fail in production due to how reasoning-enabled Gemini models account for thinking tokens and response parts:

1. **Thinking tokens count against `maxOutputTokens`**: On reasoning-enabled Gemini models (`gemini-4-hydrogen` defaults to `HIGH` thinking; `gemini-3.8-flash` defaults to `medium`), internal thought tokens share the `maxOutputTokens` budget.
   - `testLlmConnection()` currently sends `maxOutputTokens: 16` → thoughts exhaust the 16-token ceiling and return `finishReason: "MAX_TOKENS"` with empty visible text (`EMPTY_RESPONSE`), breaking **Test Connection** out of the box.
   - Stage 1 `refineShaderPrompt()` (`1024`) and Stage 2 `generateShader()` (`4096`) risk hitting `MAX_TOKENS` or the 45s timeout under `HIGH` default thinking.
   - **Planned fix**:
     - Add optional `thinkingLevel` (`"LOW" | "MEDIUM" | "HIGH"`) to `ProviderRequestOptions` in `src/llm/shader-llm-client.js`, emitted inside `generationConfig.thinkingConfig.thinkingLevel` **only** for Gemini 3/4/Helium reasoning models (`/^gemini-(?:3|4|helium)/i`, never legacy `gemini-2.x` or `gemma-*` models that would reject `thinkingLevel`).
     - `testLlmConnection()`: pass `maxTokens: 256` and `thinkingLevel: "LOW"` so connectivity checks return `"OK"` quickly and reliably.
     - `refineShaderPrompt()`: raise Gemini `maxOutputTokens` budget to `2048` (keeping `maxTokens: 1024` for non-Gemini providers so non-Gemini Stage 1 limits remain unchanged) and pass `thinkingLevel: "LOW"` for Gemini Stage 1 so refinement stays fast and punchy.
     - `generateShader()`: raise Stage 2 `maxTokens` from `4096` to `8192` and pass `thinkingLevel: "MEDIUM"` for Gemini so GLSL generation has ample output + reasoning headroom without exceeding the 45s timeout.
2. **Thought-part filtering in `extractTextFromProviderResponse`**: Filter out `p?.thought === true` parts when extracting Gemini candidate text so internal reasoning traces are never concatenated into refined prompts or GLSL output.
3. **Actionable `MAX_TOKENS` empty-response error**: If Gemini returns empty text with `candidates[0].finishReason === "MAX_TOKENS"`, return `code: "EMPTY_RESPONSE"` with a clear message explaining that the model hit its output/thinking token limit.
4. **`models/` prefix normalization**: Strip a leading `models/` prefix from Gemini model IDs (e.g. `models/gemini-4-hydrogen` → `gemini-4-hydrogen`) before `encodeURIComponent()` so users pasting full resource names from Google AI Studio or API responses do not get HTTP 404 (`models/models%2F...`).
5. **Neutral missing-API-key error text**: Change `buildProviderRequest()` error from `"${meta.label} requires an API key. Configure it in Setup & Privacy."` to `"${meta.label} requires an API key. Add one in LLM Setup."` so it is accurate on both the Web Live Demo (`index.html`) and the Extension (`options.html`).

### C. UI & User Instructions Audit Across All 4 Surfaces

1. **Single-source provider setup metadata in `LLM_PROVIDERS` (`src/llm/shader-llm-client.js`)**:
   - Extend `LlmProviderMeta` (and its JSDoc typedef for `tests/src-jsdoc-contract.test.js`) with concise, structured UI metadata:
     - `label`: `"Google Gemini API (Recommended — Free Tier)"` for Gemini (keeping OpenAI, Anthropic Claude, and OpenAI-Compatible / Ollama / Proxy crisp).
     - `setupSteps`: short ordered onboarding steps (for Gemini: 1. Create a free API key in Google AI Studio — no credit card required; 2. Paste your key below; 3. Click Test Connection / Save & Grant Host Access).
     - `keyUrl` & `keyLinkLabel`: official key portal or library link:
       - Gemini: `https://aistudio.google.com/app/apikey` (Google AI Studio)
       - OpenAI: `https://platform.openai.com/api-keys`
       - Anthropic: `https://console.anthropic.com/settings/keys`
       - Custom / Ollama: `https://ollama.com/library/qwen2.5-coder`
     - `hint`: provider-specific tip:
       - Gemini: Free Tier rate-limit & Google data-usage notice (prompts/outputs on the free tier may be used to improve Google products) + alternate free models (`gemini-3.8-flash` / `gemini-3.5-flash-lite`) + link to `https://aistudio.google.com/rate-limit`.
       - OpenAI / Anthropic: paid API key note.
       - Custom / Ollama: `ollama pull qwen2.5-coder` and `OLLAMA_ORIGINS` CORS note.
2. **Shared dynamic form binding (`src/custom-shader-panel.js`)**:
   - Extend `bindLlmConfigForm` with optional `guideEl` (rendered safely with `createElement` / `textContent` / `setAttribute` — zero `.innerHTML =` to preserve Firefox AMO audit compliance) and optional `onChange(config)` callback (fired on input/change and key clear).
   - Update `createCustomShaderPanel` default unconfigured strings (`unconfiguredIdleText`, `unconfiguredErrorText`) to highlight free Google Gemini BYOK or local Ollama.
3. **Web Live Demo / PWA (`index.html`, `styles/site.css`)**:
   - **Fix directional copy bug**: `#custom-gen-status` sits *above* `#custom-llm-details`, yet `unconfiguredIdleText` currently says `"Expand LLM Setup above..."` → fix to `"Expand LLM Setup below to start with a free Google Gemini API key (BYOK) or local Ollama, or use View / Edit GLSL."`.
   - Update `<summary>` to `LLM Setup (Free Gemini BYOK / Local Ollama)`.
   - Fix static HTML placeholders: `llm-model` → `gemini-4-hydrogen`, `llm-api-key` → `Enter Google Gemini API key` (currently hardcoded to `"Optional for local Ollama"`).
   - Update `<option value="gemini">` text to `Google Gemini API (Recommended — Free Tier)`.
   - Add `#llm-provider-guide` container inside `#custom-llm-details` and pass it plus `onChange` to `bindLlmConfigForm` so pasting a key or switching to Ollama immediately syncs `customPanel` UI state (hiding `Configure LLM` and updating `#custom-gen-status`).
   - Add minimal accessible styles in `styles/site.css` (respecting 400% reflow, `:focus-visible`, `forced-colors`, dark contrast).
4. **Extension Options & Popup (`extension/options.html`, `extension/options.js`, `extension/popup.html`, `extension/popup.css`)**:
   - Fix static HTML placeholders in `extension/options.html` (`gemini-4-hydrogen`, `Enter Google Gemini API key`) and `<option value="gemini">` label.
   - Add `#llm-provider-guide` in `extension/options.html` right below the intro paragraph, wired via `bindLlmConfigForm({ ..., guideEl })` in `extension/options.js` so users immediately see the 3-step Free Google Gemini BYOK quickstart with a clickable Google AI Studio link (`target="_blank" rel="noopener noreferrer"`), Free Tier privacy/rate-limit disclosure, and context-sensitive instructions for OpenAI, Anthropic, and Ollama.
   - Update `extension/popup.html` CTA (`#custom-setup-llm-btn`) and default unconfigured status copy to mention free Gemini BYOK / local Ollama.
   - Add minimal accessible styles for `.llm-guide` in `extension/popup.css`.
5. **Documentation & Packaged Artifacts (`docs.html`, `README.md`, `PRODUCT_VISION.md`, `extension/lib/*`, `sw.js`, `dist/pwa/*`)**:
   - Update `docs.html` (`#custom-ai`): add **Quick Start: Free Google Gemini BYOK** steps, a **Supported Providers & Default Models** table (endpoints, models, key portals, pricing/tier notes), Gemini Free Tier privacy & rate-limit disclosure, and `ollama pull qwen2.5-coder` + `OLLAMA_ORIGINS` instructions.
   - Update `README.md` and `PRODUCT_VISION.md` default-model and auto-migration notes.
   - Rebuild extension copies via `./build-extension.sh extension` and PWA staging/cache manifest via `./build-pwa.sh` (ensuring `sw.js` precache version and `dist/pwa/release-manifest.json` stay in sync).

## Scope

### In Scope

- `src/llm/shader-llm-client.js`: updated `LLM_PROVIDERS` defaults and setup metadata, `LlmProviderMeta` / `ProviderRequestOptions` JSDoc typedefs, legacy retired-model migrations, `models/` prefix stripping, gated Gemini `thinkingConfig.thinkingLevel`, raised `maxOutputTokens` budgets, `part.thought === true` filtering, `MAX_TOKENS` empty-response error, OpenAI `max_completion_tokens` & reasoning-model `temperature` omission, and neutral missing-API-key error copy.
- `src/extension/webext-api.js`: matching legacy retired-model migrations in `sanitizeLlmConfig`.
- `src/custom-shader-panel.js`: DOM-safe `guideEl` rendering and reactive `onChange` callback in `bindLlmConfigForm`, plus updated unconfigured BYOK copy in `createCustomShaderPanel`.
- `index.html`, `styles/site.css`: corrected directional copy bug (`below`), updated `<summary>`, `<option>`, static placeholders, `#llm-provider-guide` mount, `onChange` sync with `customPanel`, and accessible `.llm-guide` styles.
- `extension/options.html`, `extension/options.js`, `extension/popup.html`, `extension/popup.css`: updated `<option>`, static placeholders, `#llm-provider-guide` mount and binding, popup CTA/unconfigured copy, and accessible `.llm-guide` styles.
- `docs.html`, `README.md`, `PRODUCT_VISION.md`: Free Google Gemini BYOK quickstart, provider/model table, free-tier privacy & rate-limit disclosure, and Ollama setup instructions.
- Rebuilt artifacts: `extension/lib/*` via `./build-extension.sh extension` and `sw.js` / `dist/pwa/*` via `./build-pwa.sh`.
- Corresponding deterministic unit tests in `tests/shader-llm-client.test.js`, `tests/webext-api.test.js`, `tests/custom-shader-panel.test.js`, `tests/accessibility.test.js`, `tests/pwa-service-worker.test.js`, `tests/src-jsdoc-contract.test.js`, `tests/firefox-extension.test.js`, and `tests/popup-controller.test.js`.

### Out of Scope

- Migrating Gemini from `v1beta:generateContent` to the Interactions API.
- Adding new LLM providers or OAuth sign-in flows.
- Editing shader system prompts (`src/llm/shader-prompt.js`).
- Changing credential storage boundaries (`storage.local` vs. tab memory) or JSON export exclusions.
- Running automated tests during agent execution (Luke runs them manually).

## Ordered Implementation Steps

1. **Update provider registry and request/response compatibility in `src/llm/shader-llm-client.js`**: update `LLM_PROVIDERS` defaults and add `setupSteps`, `keyUrl`, `keyLinkLabel`, and `hint` (updating `LlmProviderMeta` and `ProviderRequestOptions` typedefs); auto-migrate retired models in `sanitizeLlmConfig` while preserving intentional active choices; strip leading `models/` prefix for Gemini; gate `thinkingConfig.thinkingLevel` to Gemini 3/4/Helium models; adjust token budgets (`256` + `LOW` for `testLlmConnection`, `2048` + `LOW` for Gemini Stage 1 `refineShaderPrompt`, `8192` + `MEDIUM` for Stage 2 `generateShader`); filter `part.thought === true` parts; improve `MAX_TOKENS` empty-response error text; use `max_completion_tokens` and reasoning-safe `temperature` omission for `provider === "openai"`; and make the missing-API-key error copy neutral (`"Add one in LLM Setup."`).
2. **Sync legacy model migrations in `src/extension/webext-api.js`**: update `sanitizeLlmConfig` so stored `gemini-2.5-flash`, `gemini-2.0-flash`, `gemini-1.5-flash`, `gemini-1.5-pro` migrate to `gemini-4-hydrogen`, `gpt-4o-mini` migrates to `gpt-6-luna`, and retired Claude 3.5 Sonnet IDs migrate to `claude-sonnet-5-6`, while preserving `gemini-3.5-flash-lite`, `gemini-3.8-flash`, and explicit custom models.
3. **Extend shared LLM setup UI in `src/custom-shader-panel.js`**: add optional `guideEl` (safe DOM creation via `createElement` / `textContent` / `setAttribute`, zero `.innerHTML =`) and `onChange(config)` to `bindLlmConfigForm`; update `createCustomShaderPanel` default unconfigured strings to reference free Google Gemini BYOK or local Ollama.
4. **Update Web Live Demo (`index.html`, `styles/site.css`)**: fix directional copy (`"Expand LLM Setup below..."`), update `<summary>`, `<option value="gemini">`, and static placeholders (`gemini-4-hydrogen`, `Enter Google Gemini API key`), add `#llm-provider-guide`, wire `guideEl` and `onChange` to `customPanel`, and add accessible `.llm-guide` styles.
5. **Update Extension UI (`extension/options.html`, `extension/options.js`, `extension/popup.html`, `extension/popup.css`)**: update `<option value="gemini">` and static placeholders in `extension/options.html`, add and bind `#llm-provider-guide` in `extension/options.js`, update popup `#custom-setup-llm-btn` and unconfigured copy in `extension/popup.html`, and add accessible `.llm-guide` styles in `extension/popup.css`.
6. **Update documentation (`docs.html`, `README.md`, `PRODUCT_VISION.md`)**: add the Free Google Gemini BYOK quickstart, Supported Providers & Default Models table, Gemini Free Tier privacy/rate-limit disclosure, and `ollama pull qwen2.5-coder` + `OLLAMA_ORIGINS` instructions.
7. **Rebuild synced artifacts and update unit tests**: run `./build-extension.sh extension` and `./build-pwa.sh` to refresh `extension/lib/*`, `sw.js`, and `dist/pwa/*`; update unit tests listed in the table below. (Do not run tests automatically; Luke runs them manually.)

## Files & Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `src/llm/shader-llm-client.js` | Edit | New provider defaults, setup metadata, retired-model migrations, `models/` stripping, Gemini `thinkingLevel` & token budgets, thought filtering, `MAX_TOKENS` message, OpenAI `max_completion_tokens` / `temperature` handling, neutral missing-key error |
| `src/extension/webext-api.js` | Edit | Mirror retired-model auto-migrations in `sanitizeLlmConfig` |
| `src/custom-shader-panel.js` | Edit | Add DOM-safe `guideEl` rendering and `onChange` callback to `bindLlmConfigForm`; update unconfigured BYOK copy |
| `index.html` | Edit | Fix `"below"` directional copy, `<summary>`, `<option>`, placeholders, `#llm-provider-guide`, and `onChange` sync |
| `styles/site.css` | Edit | Minimal accessible styles for `.llm-guide` (reflow, `:focus-visible`, `forced-colors`) |
| `extension/options.html` | Edit | Update `<option>`, placeholders, and add `#llm-provider-guide` container |
| `extension/options.js` | Edit | Wire `guideEl` into `bindLlmConfigForm` |
| `extension/popup.html` | Edit | Update `#custom-setup-llm-btn` and unconfigured copy to highlight free Gemini BYOK / Ollama |
| `extension/popup.css` | Edit | Minimal accessible styles for `.llm-guide` |
| `docs.html` | Edit | Add Free Gemini BYOK quickstart, provider/model table, free-tier privacy & rate-limit notice, Ollama pull command |
| `README.md` | Edit | Update default models, auto-migration list, and Free Gemini BYOK notes |
| `PRODUCT_VISION.md` | Edit | Update provider defaults and auto-migration summary |
| `extension/lib/*` | Rebuild | Synced copies produced by `./build-extension.sh extension` |
| `sw.js`, `dist/pwa/*` | Rebuild | Updated PWA precache version and staged release manifest via `./build-pwa.sh` |
| `tests/shader-llm-client.test.js` | Edit | Cover new defaults, migrations, `models/` stripping, `thinkingLevel` gating, token budgets, thought filtering, `MAX_TOKENS`, OpenAI payload rules, neutral missing-key error |
| `tests/webext-api.test.js` | Edit | Cover retired-model migrations and preservation of active/custom model IDs |
| `tests/custom-shader-panel.test.js` | Edit | Cover `guideEl` safe DOM rendering, `onChange` reactivity, and updated provider defaults/placeholders |
| `tests/accessibility.test.js` | Edit | Cover `#llm-provider-guide`, external link attributes, and updated setup UI semantics |
| `tests/pwa-service-worker.test.js` | Edit | Update Gemini endpoint URL fixture to `gemini-4-hydrogen` |
| `tests/src-jsdoc-contract.test.js` | Edit | Keep JSDoc typedef/export contract green if new types/exports are added |
| `tests/firefox-extension.test.js` | Edit | Verify updated fixture defaults and Firefox AMO no-`innerHTML` audit |
| `tests/popup-controller.test.js` | Edit | Verify updated fixture defaults and unconfigured setup copy |

## Verification

### Automated Tests (run manually by Luke)

```bash
./test.sh --check tests/shader-llm-client.test.js tests/webext-api.test.js tests/custom-shader-panel.test.js tests/accessibility.test.js tests/pwa-service-worker.test.js tests/pwa-package.test.js tests/extension-package.test.js tests/firefox-extension.test.js tests/src-jsdoc-contract.test.js tests/popup-controller.test.js
```

Full suite:

```bash
./test.sh --check
```

### Manual Browser & Live BYOK Checks

1. **Web Live Demo (`index.html#custom`)**: verify default Gemini model/placeholder (`gemini-4-hydrogen`, `Enter Google Gemini API key`), corrected `"below"` status wording, 3-step Free BYOK guide with working Google AI Studio link (`target="_blank" rel="noopener noreferrer"`), immediate status update on pasting a key, and live **Test Connection** + **Generate Avatar** with a free Google AI Studio key on `gemini-4-hydrogen`.
2. **Extension Options (`extension/options.html#llm-setup`) & Popup (`extension/popup.html`)**: verify Free BYOK guide renders cleanly, switching providers swaps defaults and guide content without overwriting user edits, **Save & Grant Host Access** + **Test Connection** succeeds on `gemini-4-hydrogen`, and legacy stored configs (`gemini-2.5-flash`, `gpt-4o-mini`, `claude-3-5-sonnet-latest`) auto-migrate cleanly.
3. **Docs (`docs.html#custom-ai`)**: verify docs search still finds Gemini/BYOK/Ollama/models and all external links use `target="_blank" rel="noopener noreferrer"`.
4. **Build audits**: verify Firefox AMO audit (`auditExtensionForFirefox`) and PWA audit (`auditPwa` / `auditPagesBundle`) pass cleanly.
