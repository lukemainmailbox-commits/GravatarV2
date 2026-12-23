# Enhance JSDoc Across `src/` — TDD Implementation Plan

> Specification / natural language plan: [src-jsdoc-enhancement.plan.md](./src-jsdoc-enhancement.plan.md)

## Goal

Implement [src-jsdoc-enhancement.plan.md](./src-jsdoc-enhancement.plan.md) using strict **Red -> Green -> Refactor** TDD so all 8 missing or partially documented files in `src/` expose concise, TypeScript-compatible public API JSDoc (`@typedef`, `@param`, `@returns`, `@type`) with zero file header comments and zero runtime changes, backed by deterministic contract tests and synced build artifacts.

## Scope

### In Scope

- Adding/completing concise public API JSDoc and `@typedef` definitions in the 8 target `src/` files:
  - `src/site-config.js`, `src/pwa-register.js`, `src/site-ui.js`, `src/docs-search.js`
  - `src/shaders/custom-shader-validator.js`, `src/llm/shader-prompt.js`, `src/llm/shader-llm-client.js`, `src/extension/webext-api.js`
- Creating `tests/src-jsdoc-contract.test.js` with deterministic happy-path, sad-path, and edge-case tests for the JSDoc audit helper and all 8 target files.
- Re-syncing derived build outputs (`extension/lib/`, `extension/page-bridge.js`, `dist/pwa/`, and `sw.js` if cache hash changes).

### Out of Scope

- Modifying the 12 already-documented `src/` files (including leaving legacy `@fileoverview` headers on the 4 older audio/camera files untouched).
- Adding JSDoc to internal non-exported helper functions.
- Changing runtime code, export names, or function signatures.
- Adding `// @ts-check` directives or introducing `deno.json`.

---

## Requirements Traceability Matrix

| ID | Requirement / Behavior | TDD Phase | Source File(s) | Target Test File(s) |
| --- | --- | --- | --- | --- |
| `JSD-1` | Deterministic JSDoc contract audit helper validates attached export JSDoc, allows line-1 export JSDoc, rejects missing/empty blocks, rejects `@fileoverview`/`@module`/unattached leading headers, rejects exported `const` without `@type`, rejects exported `function` without `@returns`, and rejects parameterized exports missing `@param` | Phase 1 | `tests/src-jsdoc-contract.test.js` | `tests/src-jsdoc-contract.test.js` |
| `JSD-2` | Base PWA / landing-site modules expose complete public API JSDoc and `@typedef`s (`BrowserTarget`, `StoreListingStatus`, `StoreListing`, `SupportedPlatform`, `AvatarModeSummary`, `StoreAction`, `PwaState`, `PwaControllerOptions`, `PwaInitResult`, `PwaInstallOutcome`, `PwaController`) with no file headers and internal `detectStandalone` left undocumented | Phase 2 | `src/site-config.js`, `src/pwa-register.js` | `tests/src-jsdoc-contract.test.js` |
| `JSD-3` | Remaining PWA / landing-site modules expose complete public API JSDoc, cross-module `import("./site-config.js")` / `import("./pwa-register.js")` typedef references in `src/site-ui.js`, and `@typedef`s (`NavPageId`, `MarkActiveNavLinkOptions`, `RenderInstallCardsOptions`, `RenderInstallCardsResult`, `WireSitePwaHeaderOptions`, `SitePwaHeaderHandle`, `DocSectionElement`, `DocsSearchControllerOptions`, `DocsSearchController`) with internal helpers left undocumented | Phase 3 | `src/site-ui.js`, `src/docs-search.js` | `tests/src-jsdoc-contract.test.js` |
| `JSD-4` | Shader validator and LLM modules document all exported constants with `@type`, define named `@typedef`s (`CustomGlslValidationResult`, `StarterAvatarPrompt`, `ShaderPromptMessages`, `RepairMessageParams`, `LlmProviderId`, `LlmProviderMeta`, `SanitizedLlmConfig`, `ProviderRequestOptions`, `ShaderRepairContext`, `GenerateShaderParams`, `GenerateShaderResult`, `TestLlmConnectionParams`, `TestLlmConnectionResult`), reference them in exported function JSDoc, add no file headers, and leave private `executeLlmRequest` undocumented | Phase 4 | `src/shaders/custom-shader-validator.js`, `src/llm/shader-prompt.js`, `src/llm/shader-llm-client.js` | `tests/src-jsdoc-contract.test.js` |
| `JSD-5` | `src/extension/webext-api.js` documents all 7 missing exported constants with `@type`, adds missing `@returns` tags to 10 exported functions, adds descriptions to `sanitize*` exports, defines named `@typedef`s (`CustomShaderStatus`, `CustomShaderRecord`, `StoredLlmConfig`, `CustomGenStatus`, `CustomGenState`, `LlmHostPermissionResult`, `CallSiteHostPermissionResult`, `ActiveTabStatusResult`), references them in subscribers/query functions, adds no file headers, and leaves private local-storage helpers undocumented | Phase 5 | `src/extension/webext-api.js` | `tests/src-jsdoc-contract.test.js` |
| `JSD-6` | Derived build outputs (`extension/lib/*`, `extension/page-bridge.js`, `dist/pwa/`, `sw.js` if updated) are re-synced so package byte-equality checks pass | Phase 6 | `extension/lib/*`, `extension/page-bridge.js`, `dist/pwa/`, `sw.js` | `tests/extension-package.test.js`, `tests/pwa-package.test.js` |
| `JSD-7` | `deno check src/*.js src/shaders/*.js src/llm/*.js src/extension/*.js scripts/*.js` exits `0` with zero diagnostics and `git diff` shows comments-only changes in `src/` | Phase 6 | All 8 `src/` files | Static check + manual review |

---

## TDD Workflow & Harness Rules

1. **Red**: Add failing deterministic `Deno.test` assertions for each phase's contract checks before editing the target `src/` files.
2. **Green**: Add the smallest concise public API JSDoc and `@typedef` blocks that satisfy every contract check without altering runtime code.
3. **Refactor**: Reuse shared `@typedef` names across functions and modules, trim redundant prose, ensure zero file header comments, and keep internal helpers undocumented.
4. **Manual Test Execution**: Per Luke's Coding Harness, do **not** run `deno test` or `./test.sh` automatically; list the test files and command (`./test.sh --check`) so Luke runs them manually.

---

## Ordered Phased TDD Implementation Steps

### Phase 1: Contract Audit Harness & Synthetic Edge-Case Tests (`JSD-1`)
**Target Test File**: `tests/src-jsdoc-contract.test.js`

#### Red — Tests to Write First
Build a small deterministic in-test helper that inspects JS module source text for exported declarations and leading comments, and write unit tests covering:
- **Happy paths**:
  - Accepts an exported `const` with an immediately attached `/** ... @type {...} */` block.
  - Accepts a line-1 exported `const` whose JSDoc block starts on line 1 with no blank line and no `@fileoverview`/`@module` (treated as symbol JSDoc, not a file header).
  - Accepts an exported `function` / `async function` with an attached JSDoc block containing `@param` for each parameter and `@returns`.
- **Sad paths / edge cases**:
  - Rejects an export with no attached JSDoc block (including a detached block separated by a blank line).
  - Rejects an empty `/** */` block.
  - Rejects a file containing `@fileoverview` or `@module`, or a standalone leading JSDoc block before `import`/`export`.
  - Rejects an exported `const` missing `@type`.
  - Rejects an exported `function` missing `@returns`.
  - Rejects an exported `function` with a parameter missing a matching `@param` tag.

#### Green / Refactor
- Implement the minimal audit helper cleanly inside `tests/src-jsdoc-contract.test.js` (no production code changes).

---

### Phase 2: Base PWA / Landing-Site Modules (`JSD-2`)
**Target Source**: `src/site-config.js`, `src/pwa-register.js`
**Target Tests**: `tests/src-jsdoc-contract.test.js`

#### Red — Tests to Write First
- Assert every export in `src/site-config.js` (`SITE_VERSION`, `SUPPORT_URL`, `STORE_LISTINGS`, `SUPPORTED_PLATFORMS`, `AVATAR_MODES`, `detectBrowserTarget`, `resolveStoreAction`) has attached JSDoc with `@type` or `@param`/`@returns`.
- Assert `src/site-config.js` defines `@typedef`s: `BrowserTarget`, `StoreListingStatus`, `StoreListing`, `SupportedPlatform`, `AvatarModeSummary`, `StoreAction`.
- Assert `src/pwa-register.js` export `createPwaController` has attached JSDoc with `@param`/`@returns` and defines `@typedef`s: `PwaState`, `PwaControllerOptions`, `PwaInitResult`, `PwaInstallOutcome`, `PwaController`.
- Assert neither file has a file header comment and internal helper `detectStandalone` in `src/pwa-register.js` has no JSDoc block.
- Assert runtime export sets are unchanged.

#### Green
- Add the concise `@typedef`s and public export JSDoc to `src/site-config.js` and `src/pwa-register.js`.

#### Refactor
- Ensure line-1 symbol JSDoc in `src/site-config.js` attaches directly to `SITE_VERSION` with no blank line.

---

### Phase 3: Remaining PWA / Landing-Site Modules (`JSD-3`)
**Target Source**: `src/site-ui.js`, `src/docs-search.js`
**Target Tests**: `tests/src-jsdoc-contract.test.js`

#### Red — Tests to Write First
- Assert every export in `src/site-ui.js` (`markActiveNavLink`, `renderInstallCards`, `wireSitePwaHeader`) has attached JSDoc with `@param`/`@returns`.
- Assert `src/site-ui.js` imports typedefs via `import("./site-config.js")` (`BrowserTarget`, `StoreListing`) and `import("./pwa-register.js")` (`PwaController`, `PwaControllerOptions`, `PwaInitResult`), and defines `@typedef`s: `NavPageId`, `MarkActiveNavLinkOptions`, `RenderInstallCardsOptions`, `RenderInstallCardsResult`, `WireSitePwaHeaderOptions`, `SitePwaHeaderHandle`.
- Assert every export in `src/docs-search.js` (`matchesDocQuery`, `filterDocSections`, `createDocsSearchController`) has attached JSDoc with `@param`/`@returns`, and defines `@typedef`s: `DocSectionElement`, `DocsSearchControllerOptions`, `DocsSearchController`.
- Assert neither file has a file header comment and internal helpers (`resolveNavPageId`, `clearChildren`, `tokenizeQuery`, `getSectionText`) remain undocumented.

#### Green
- Add the concise `@typedef`s, cross-module type imports, and public export JSDoc to `src/site-ui.js` and `src/docs-search.js`.

#### Refactor
- Confirm option properties and return shapes match actual runtime behavior verbatim (including optional fields).

---

### Phase 4: Shader Validator & LLM Modules (`JSD-4`)
**Target Source**: `src/shaders/custom-shader-validator.js`, `src/llm/shader-prompt.js`, `src/llm/shader-llm-client.js`
**Target Tests**: `tests/src-jsdoc-contract.test.js`

#### Red — Tests to Write First
- Assert `src/shaders/custom-shader-validator.js` documents `MAX_CUSTOM_GLSL_BYTES`, `MAX_CUSTOM_PROMPT_LENGTH`, `MAX_CUSTOM_TITLE_LENGTH`, `CUSTOM_SHADER_UNIFORMS` with `@type`, defines `@typedef CustomGlslValidationResult`, and uses it in `validateCustomGlsl` `@returns`.
- Assert `src/llm/shader-prompt.js` documents `STARTER_AVATAR_PROMPTS` and `SHADER_SYSTEM_PROMPT` with `@type`, defines `@typedef`s `StarterAvatarPrompt`, `ShaderPromptMessages`, `RepairMessageParams`, and references them in `buildGenerationMessages` and `buildRepairMessages`.
- Assert `src/llm/shader-llm-client.js` documents `LLM_PROVIDERS` with `@type`, defines `@typedef`s `LlmProviderId`, `LlmProviderMeta`, `SanitizedLlmConfig`, `ProviderRequestOptions`, `ShaderRepairContext`, `GenerateShaderParams`, `GenerateShaderResult`, `TestLlmConnectionParams`, `TestLlmConnectionResult`, and uses them across `sanitizeLlmConfig`, `resolveLlmEndpoint`, `buildProviderRequest`, `extractTextFromProviderResponse`, `generateShader`, and `testLlmConnection`.
- Assert none of the 3 files has a file header comment and private `executeLlmRequest` remains undocumented.

#### Green
- Update JSDoc blocks and add the named `@typedef`s in all 3 files without touching runtime logic.

#### Refactor
- Keep existing contract wording accurate and eliminate repeated inline union/object shapes in favor of the new typedefs.

---

### Phase 5: Extension Storage / API Wrapper (`JSD-5`)
**Target Source**: `src/extension/webext-api.js`
**Target Tests**: `tests/src-jsdoc-contract.test.js`

#### Red — Tests to Write First
- Assert the 7 previously undocumented exported constants (`CUSTOM_SHADER_STORAGE_KEY`, `LLM_CONFIG_STORAGE_KEY`, `CUSTOM_GEN_STATE_KEY`, `CALL_SITE_ORIGINS`, `DEFAULT_CUSTOM_SHADER_RECORD`, `DEFAULT_LLM_CONFIG`, `DEFAULT_CUSTOM_GEN_STATE`) have attached JSDoc with `@type`.
- Assert `sanitizeCustomShaderRecord`, `sanitizeLlmConfig`, and `sanitizeCustomGenState` have concise summary descriptions alongside `@param`/`@returns`.
- Assert all 10 functions previously missing `@returns` (`loadCustomShaderRecord`, `saveCustomShaderRecord`, `loadLlmConfig`, `saveLlmConfig`, `clearLlmApiKey`, `loadCustomGenState`, `saveCustomGenState`, `hasLlmHostPermission`, `requestLlmHostPermission`, `requestCallSiteHostPermissions`) declare `@returns`.
- Assert `@typedef`s `CustomShaderStatus`, `CustomShaderRecord`, `StoredLlmConfig`, `CustomGenStatus`, `CustomGenState`, `LlmHostPermissionResult`, `CallSiteHostPermissionResult`, `ActiveTabStatusResult` exist and are referenced in `subscribeCustomShaderChanges`, `subscribeCustomGenStateChanges`, and `queryActiveTabStatus`.
- Assert no file header comment was added and internal helpers (`capGlslString`, `sanitizeUpdatedAt`, `readLocalOnlyKey`, `writeLocalOnlyKey`) remain undocumented.

#### Green
- Add the typedefs, constant `@type` blocks, descriptions, and `@returns` annotations in `src/extension/webext-api.js`.

#### Refactor
- Verify all existing JSDoc blocks remain accurate and consistent with the new typedef names.

---

### Phase 6: Artifact Sync, Static Check & Manual Test Hand-Off (`JSD-6`, `JSD-7`)
**Target Outputs**: `extension/lib/*`, `extension/page-bridge.js`, `dist/pwa/`, `sw.js` (if updated)

1. Run `./build-extension.sh --no-xcode` and `./build-pwa.sh` (or `./build.sh`) so derived extension/PWA artifacts match the updated `src/` files.
2. Run `deno check src/*.js src/shaders/*.js src/llm/*.js src/extension/*.js scripts/*.js` and confirm exit code `0` with zero diagnostics.
3. Inspect `git diff -- src/` to confirm comments-only changes and zero file header comments.
4. **Do NOT run `deno test` / `./test.sh` automatically.** Hand off the manual verification command and test files to Luke:
   - `./test.sh --check`
   - New test file: `tests/src-jsdoc-contract.test.js`
   - Related existing suites: `tests/extension-package.test.js`, `tests/pwa-package.test.js`, `tests/site-config.test.js`, `tests/site-ui.test.js`, `tests/docs-search.test.js`, `tests/pwa-register.test.js`, `tests/custom-shader-validator.test.js`, `tests/shader-prompt.test.js`, `tests/shader-llm-client.test.js`, `tests/webext-api.test.js`
