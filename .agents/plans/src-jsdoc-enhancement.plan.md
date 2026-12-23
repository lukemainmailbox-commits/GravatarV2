# Enhance JSDoc Across `src/`

## Goal

Add concise, TypeScript-compatible public API JSDoc (`@typedef`, `@param`, `@returns`, `@type`) across the 8 files in `src/` that currently have missing or partial JSDoc so IDE IntelliSense, `deno check`, and module contracts match the rest of `src/` without altering runtime behavior.

## Audit Summary & Current Gaps

Four newer PWA/site modules have no JSDoc at all, and four existing modules have undocumented exported constants, missing `@returns` tags, or inline object types that should be promoted to reusable `@typedef`s:

| File | Current State | Gaps to Address |
| --- | --- | --- |
| `src/site-config.js` | Undocumented (0 JSDoc) | Exports: `SITE_VERSION`, `SUPPORT_URL`, `STORE_LISTINGS`, `SUPPORTED_PLATFORMS`, `AVATAR_MODES`, `detectBrowserTarget(navigatorObj)`, `resolveStoreAction(listing)`. Add `@typedef`s: `BrowserTarget`, `StoreListingStatus`, `StoreListing`, `SupportedPlatform`, `AvatarModeSummary`, `StoreAction`. |
| `src/pwa-register.js` | Undocumented (0 JSDoc) | Export: `createPwaController(options = {})`. Add `@typedef`s: `PwaState`, `PwaControllerOptions`, `PwaInitResult`, `PwaInstallOutcome`, `PwaController`. Leave internal `detectStandalone` and nested handlers undocumented. |
| `src/site-ui.js` | Undocumented (0 JSDoc) | Exports: `markActiveNavLink(options = {})`, `renderInstallCards(options = {})`, `wireSitePwaHeader(options = {})`. Import typedefs from `./site-config.js` (`BrowserTarget`, `StoreListing`) and `./pwa-register.js` (`PwaController`, `PwaControllerOptions`, `PwaInitResult`). Add `@typedef`s: `NavPageId`, `MarkActiveNavLinkOptions`, `RenderInstallCardsOptions`, `RenderInstallCardsResult`, `WireSitePwaHeaderOptions`, `SitePwaHeaderHandle`. Leave internal `resolveNavPageId` and `clearChildren` undocumented. |
| `src/docs-search.js` | Undocumented (0 JSDoc) | Exports: `matchesDocQuery(text, query)`, `filterDocSections(sections, query)`, `createDocsSearchController(options = {})`. Add `@typedef`s: `DocSectionElement`, `DocsSearchControllerOptions`, `DocsSearchController`. Leave internal `tokenizeQuery` and `getSectionText` undocumented. |
| `src/shaders/custom-shader-validator.js` | Partial | Add JSDoc + `@type` to undocumented exported constants: `MAX_CUSTOM_GLSL_BYTES`, `MAX_CUSTOM_PROMPT_LENGTH`, `MAX_CUSTOM_TITLE_LENGTH`, `CUSTOM_SHADER_UNIFORMS`. Add `@typedef CustomGlslValidationResult` and use it in `validateCustomGlsl` `@returns`. |
| `src/llm/shader-prompt.js` | Partial | Add `@typedef`s: `StarterAvatarPrompt`, `ShaderPromptMessages`, `RepairMessageParams`. Add JSDoc + `@type` to undocumented exported constants: `STARTER_AVATAR_PROMPTS`, `SHADER_SYSTEM_PROMPT`. Reference the typedefs in `buildGenerationMessages` and `buildRepairMessages`. |
| `src/llm/shader-llm-client.js` | Partial | Add `@typedef`s: `LlmProviderId`, `LlmProviderMeta`, `SanitizedLlmConfig`, `ProviderRequestOptions`, `ShaderRepairContext`, `GenerateShaderParams`, `GenerateShaderResult`, `TestLlmConnectionParams`, `TestLlmConnectionResult`. Add JSDoc + `@type` to `LLM_PROVIDERS`. Update exported function JSDoc (`sanitizeLlmConfig`, `resolveLlmEndpoint`, `buildProviderRequest`, `extractTextFromProviderResponse`, `generateShader`, `testLlmConnection`) to reference the named typedefs. Leave internal `executeLlmRequest` undocumented. |
| `src/extension/webext-api.js` | Partial | Add `@typedef`s: `CustomShaderStatus`, `CustomShaderRecord`, `StoredLlmConfig`, `CustomGenStatus`, `CustomGenState`, `LlmHostPermissionResult`, `CallSiteHostPermissionResult`, `ActiveTabStatusResult`. Add JSDoc + `@type` to the 7 undocumented exported constants: `CUSTOM_SHADER_STORAGE_KEY`, `LLM_CONFIG_STORAGE_KEY`, `CUSTOM_GEN_STATE_KEY`, `CALL_SITE_ORIGINS`, `DEFAULT_CUSTOM_SHADER_RECORD`, `DEFAULT_LLM_CONFIG`, `DEFAULT_CUSTOM_GEN_STATE`. Add concise descriptions to `sanitizeCustomShaderRecord`, `sanitizeLlmConfig`, and `sanitizeCustomGenState`. Add missing `@returns` tags to `loadCustomShaderRecord`, `saveCustomShaderRecord`, `loadLlmConfig`, `saveLlmConfig`, `clearLlmApiKey`, `loadCustomGenState`, `saveCustomGenState`, `hasLlmHostPermission`, `requestLlmHostPermission`, and `requestCallSiteHostPermissions`. Reference the new typedefs in `subscribeCustomShaderChanges`, `subscribeCustomGenStateChanges`, and `queryActiveTabStatus`. Leave internal helpers (`capGlslString`, `sanitizeUpdatedAt`, `readLocalOnlyKey`, `writeLocalOnlyKey`) undocumented. |

## Style Conventions

- Match the existing JSDoc style in `src/avatar-settings.js` and `src/avatar-engine.js`: concise summaries, explicit `@typedef`, `@param`, `@returns`, and `@type` annotations.
- **No file header comments** (`@fileoverview`, `@module`, or standalone leading block comments before `import`/`export`).
- Keep descriptions short and intent-focused; avoid restating obvious parameter or constant names.
- Document exported public APIs only — do not add JSDoc to internal non-exported helpers.

## Scope

### In Scope

- Adding/completing concise public API JSDoc and `@typedef` definitions across the 8 `src/` files listed above.
- Adding a deterministic JSDoc contract test suite in `tests/src-jsdoc-contract.test.js`.
- Re-syncing derived build outputs whose sources are among the 8 files (`extension/lib/` and `extension/page-bridge.js` via `./build-extension.sh`, and `dist/pwa/` and `sw.js` via `./build-pwa.sh` or `./build.sh`).

### Out of Scope

- Modifying the 12 already-documented `src/` files (including leaving legacy `@fileoverview` headers on the 4 older audio/camera files untouched since those files are not being modified).
- Documenting private/internal helper functions.
- Changing any runtime logic, export names, or function signatures.
- Adding `// @ts-check` directives or introducing `deno.json`.

## Ordered Implementation Steps

1. **Document base PWA / landing-site modules**: `src/site-config.js` and `src/pwa-register.js` (defines the `@typedef`s imported by `src/site-ui.js`).
2. **Document remaining PWA / landing-site modules**: `src/site-ui.js` and `src/docs-search.js`.
3. **Document shader validator and LLM modules**: `src/shaders/custom-shader-validator.js`, `src/llm/shader-prompt.js`, and `src/llm/shader-llm-client.js`.
4. **Complete JSDoc in extension storage/API wrapper**: `src/extension/webext-api.js`.
5. **Add deterministic JSDoc contract tests**: create `tests/src-jsdoc-contract.test.js` covering the parser/validator logic and all 8 target files.
6. **Re-sync extension and PWA build artifacts**: run `./build-extension.sh --no-xcode` and `./build-pwa.sh` (or `./build.sh`).
7. **Run static type-checking and hand off tests**: run `deno check src/*.js src/shaders/*.js src/llm/*.js src/extension/*.js scripts/*.js`, inspect `git diff` to confirm comments-only changes in `src/`, and hand off the test file list for manual execution.

## Files Likely to Be Touched

- **Source files (8)**:
  - `src/site-config.js`
  - `src/pwa-register.js`
  - `src/site-ui.js`
  - `src/docs-search.js`
  - `src/shaders/custom-shader-validator.js`
  - `src/llm/shader-prompt.js`
  - `src/llm/shader-llm-client.js`
  - `src/extension/webext-api.js`
- **Tests (1 new)**:
  - `tests/src-jsdoc-contract.test.js`
- **Synced build outputs**:
  - `extension/lib/shaders/custom-shader-validator.js`
  - `extension/lib/llm/shader-prompt.js`
  - `extension/lib/llm/shader-llm-client.js`
  - `extension/lib/extension/webext-api.js`
  - `extension/page-bridge.js`
  - `dist/pwa/`
  - `sw.js` (if cache hash changes)

## Verification

- **Static check**: `deno check src/*.js src/shaders/*.js src/llm/*.js src/extension/*.js scripts/*.js` exits `0` with no diagnostics.
- **Manual test execution (run by Luke)**: `./test.sh --check` (or `deno test --allow-read tests/src-jsdoc-contract.test.js` plus existing unit and package tests). Do not run tests automatically during implementation.
- **Manual diff / spot check**:
  - Confirm zero runtime behavior changes in `git diff` across the 8 `src/` files.
  - Confirm zero file header comments (`@fileoverview`, `@module`, or unattached leading block comments) were added to any edited file.
  - Spot-check IDE hover types on exported functions, constants, and cross-module typedef imports (`src/site-ui.js` importing types from `src/site-config.js` and `src/pwa-register.js`).

## Pitfalls & Notes

- **Line-1 export JSDoc vs. file header comments**: In files that begin directly with `export const` (such as `SITE_VERSION` in `src/site-config.js` and `MAX_CUSTOM_GLSL_BYTES` in `src/shaders/custom-shader-validator.js`), a JSDoc block placed directly above line 1 with no blank line and no `@fileoverview`/`@module` is symbol JSDoc attached to that export — not a file header comment.
- **Byte-for-byte extension sync**: `tests/extension-package.test.js` checks that synced copies under `extension/lib/` match their `src/` originals byte-for-byte, so artifact sync must run after editing `src/`.
