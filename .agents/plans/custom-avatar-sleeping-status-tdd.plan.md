# Custom avatar sleeping status between LLM requests: TDD plan

Companion to [custom-avatar-sleeping-status.plan.md](./custom-avatar-sleeping-status.plan.md).

## Tests to write first (red), then implement (green)

### 1. Pacer & stage transitions in `tests/shader-llm-client.test.js`

- **Pacer `onWaitStart` callback (`createLlmRequestPacer`):**
  - Happy: invokes `onWaitStart(remaining)` with the remaining wait ms when `remaining > 0` before sleeping (both full 1500ms and partial e.g. 900ms).
  - Edge (no spurious flash): does **not** invoke `onWaitStart` on the first request (`lastResponseAt === null`), when `elapsed >= minPauseMs`, when `minPauseMs <= 0`, or when `signal` is already aborted.
  - Edge (single notification per wait): if `sleepFn` wakes early and the loop sleeps a second time before `minPauseMs` elapses, `onWaitStart` is still invoked only once for that `waitBeforeRequest` call.
- **Stage sequence in `generateShader` and `refineShaderPrompt`:**
  - Happy (`refine -> sleep -> generate -> sleep -> repair`): with a deterministic pacer (`minPauseMs: 1500`), `generateShader` emits `["refining", "sleeping", "generating"]`, and an immediate follow-up repair call emits `["sleeping", "repairing"]`.
  - Happy (soft Stage 1 fallback): when Stage 1 returns `EMPTY_RESPONSE` or `INVALID_REFINED_PROMPT`, `generateShader` still emits `["refining", "sleeping", "generating"]`.
  - Happy (back-to-back generation within 1.5s): when `lastResponseAt` is still within cooldown before Stage 1, `generateShader` emits `["sleeping", "refining", "sleeping", "generating"]` (and `skipRefinement: true` emits `["sleeping", "generating"]`).
  - Happy (no pause): with `NO_PAUSE_PACER`, `generateShader` emits `["refining", "generating"]`, `skipRefinement: true` emits `["generating"]`, and `repairContext` emits `["repairing"]` (update existing Case 6 assertion from `[]` to `["repairing"]`).
  - Sad (abort during sleep): aborting while sleeping between Stage 1 and Stage 2 emits `["refining", "sleeping"]` only — `"generating"` is never emitted and no second HTTP request is sent.
  - Sad (abort during pre-repair sleep): aborting while sleeping before repair emits `["sleeping"]` only — `"repairing"` is never emitted and no HTTP request is sent.
  - Sad (`CONFIG_ERROR`): missing API key or invalid endpoint returns `CONFIG_ERROR` with `stages` remaining `[]` (no `"sleeping"` or `"refining"`).

### 2. Generation state sanitization in `tests/webext-api.test.js`

- Happy: `sanitizeCustomGenState({ status: "sleeping", requestId: "req-sleep", prompt: "Fox" })` preserves `status: "sleeping"` and `requestId: "req-sleep"`.
- Happy: `saveCustomGenState({ status: "sleeping", ... }, root)` and `loadCustomGenState(root)` round-trip `"sleeping"` through `storage.session` / `storage.local`.
- Sad: unknown statuses still sanitize to `"idle"`.

### 3. Runner forwarding & panel UI in `tests/custom-shader-panel.test.js`

- **`createDirectLlmRunner`:**
  - Happy: forwards `onStageChange` (both call-level and constructor-level fallback) into the initial `generateShaderFn` call, the automatic `INVALID_GLSL` retry call, and `runner.repair(...)`, propagating `"refining" -> "sleeping" -> "generating" -> "sleeping" -> "repairing"`.
- **`createCustomShaderPanel`:**
  - Happy: when `genState.status === "sleeping"`, `syncUI()` sets `generateBtn.disabled = true`, `generateBtn.textContent = "Sleeping..."`, `genStatusEl.textContent = "sleeping..."`, `cancelBtn.hidden = false`, and `revertBtn.hidden = true`.
  - Edge (double-click guard): clicking `generateBtn` while `status === "sleeping"` is ignored and does not trigger a second `requestGenerate` call.
  - Edge (cancel while sleeping): clicking `cancelBtn` during `"sleeping"` invokes `requestCancel`, resets `genState.status` to `"idle"`, re-enables `generateBtn`, and hides `cancelBtn`.
  - Edge (repair child `requestId` non-clobbering): during an in-flight `compileAndPromoteCandidate` for `"req-1"` that calls `requestRepair` with `"req-1-r1"`, receiving `panel.setGenState({ status: "sleeping", requestId: "req-1-r1", ... })` and then `status: "repairing"` updates the UI to `"sleeping..."` -> `"Repairing GLSL compile errors..."` without superseding `"req-1"` when `requestRepair` resolves and promotes the repaired shader.
  - Edge (popup reopen mid-sleep): initializing or calling `panel.setGenState({ status: "sleeping", requestId: "req-bg-1", ... })` when no local request is active records `activeRequestId` so a subsequent `"ready"` transition for `"req-bg-1"` promotes cleanly.

### 4. Extension popup storage sync in `tests/popup-controller.test.js`

- Happy: initializing the popup with stored `CUSTOM_GEN_STATE_KEY` having `status: "sleeping"` renders `"sleeping..."` in `#custom-gen-status`, `"Sleeping..."` (disabled) on `#custom-generate-btn`, and shows `#custom-cancel-btn`.
- Happy: emitting a `storage.onChanged` event transitioning `"refining"` -> `"sleeping"` -> `"generating"` updates `#custom-gen-status` and `#custom-generate-btn` live.

### 5. Extension background persistence in `tests/firefox-extension.test.js`

- Happy: running `GENERATE_CUSTOM_SHADER` (refine -> pause -> generate, plus `INVALID_GLSL` auto-repair) and `REPAIR_CUSTOM_SHADER` persists `"sleeping"` between HTTP requests in `CUSTOM_GEN_STATE_KEY`, transitions back to `"generating"` / `"repairing"` when each HTTP request runs, and settles on `"ready"` (not overwritten by a late `"sleeping"` write).
- Sad: aborting via `CANCEL_CUSTOM_SHADER` while sleeping settles to `"idle"` and does not overwrite with `"generating"` or `"repairing"`.

### 6. PWA `index.html` stage wiring in `tests/shader-contract.test.js`

- Happy: verify `index.html`'s module script forwards `onStageChange` on both `llmRunner.generate(...)` and `llmRunner.repair(...)` and allows `"sleeping"` and `"repairing"` in its in-flight status guard.

## Implementation order

1. Add/update the tests in sections 1–6 (red against current code).
2. Implement `src/llm/shader-llm-client.js` (pacer `onWaitStart` + `executeLlmRequest` / `refineShaderPrompt` / `generateShader` stage timing & JSDoc).
3. Implement `src/extension/webext-api.js` (add `"sleeping"` to `CustomGenStatus` & `CUSTOM_GEN_STATUSES`).
4. Implement `src/custom-shader-panel.js` (`createDirectLlmRunner` stage forwarding + `createCustomShaderPanel` busy state, UI labels, and repair-safe `setGenState`).
5. Implement `extension/background.js` (persist `"sleeping"` / `"repairing"` across generate, `INVALID_GLSL` auto-repair, and `REPAIR_CUSTOM_SHADER`, awaiting `stageSaveChain`).
6. Implement `index.html` (shared `applyPwaStage` helper wired to both `llmRunner.generate` and `llmRunner.repair`).
7. Run `./build.sh` so `extension/lib/` stays synced with `src/`, and run `./format.sh --check`.
8. Tell Luke which test files were updated so he can run `./test.sh` manually (per repo rules, the agent does not run tests).
