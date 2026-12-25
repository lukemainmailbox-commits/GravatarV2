# Custom avatar sleeping status between LLM requests

## Goal

Show `"sleeping..."` in the custom avatar creation UI (both the PWA and the browser extension popup) whenever the LLM request pacer pauses between sequential HTTP requests (`refine -> generate -> fix`), then transition cleanly into the next active stage once the pause ends.

## In scope

- Emit a `"sleeping"` stage from `src/llm/shader-llm-client.js` only when `createLlmRequestPacer().waitBeforeRequest(...)` actually waits (`remaining > 0`), and emit the active stage (`"refining"`, `"generating"`, or `"repairing"`) right when the HTTP request starts.
- Allow `"sleeping"` as a valid `CustomGenStatus` in `src/extension/webext-api.js` so `storage.session` / `storage.local` persistence and `storage.onChanged` updates preserve it.
- Forward stage transitions (including `"sleeping"` and `"repairing"`) across all steps — initial refine, generate, static `INVALID_GLSL` auto-repair, and GPU compile-error repair — in both:
  - PWA (`src/custom-shader-panel.js` `createDirectLlmRunner` + `index.html`)
  - Extension (`extension/background.js` -> `storage` -> `src/extension/popup-controller.js`)
- Treat `"sleeping"` as a busy state in `createCustomShaderPanel` (`src/custom-shader-panel.js`):
  - `#custom-gen-status` displays `"sleeping..."` (polite live region).
  - `#custom-generate-btn` stays disabled and displays `"Sleeping..."` (matching `"Refining..."` / `"Generating..."` / `"Repairing..."`).
  - `#custom-cancel-btn` stays visible so the user can abort during the pause, and `#custom-revert-btn` stays hidden.
- Preserve `activeRequestId` tracking in `createCustomShaderPanel.setGenState` during `"sleeping"` without letting repair child IDs (`<requestId>-r<n>`) supersede an in-flight `compileAndPromoteCandidate` call.
- Update JSDoc typedefs across `src/` so `tests/src-jsdoc-contract.test.js` continues to pass.

## Out of scope

- Changing the 1500ms cooldown duration (`MIN_LLM_REQUEST_PAUSE_MS`) or adding a numeric countdown timer.
- Adding `"sleeping..."` to the Options page "Test Connection" flow (`testLlmConnection` is a single standalone check, not the custom avatar generation UI).
- Changing HTML layout or CSS styling (`#custom-gen-status` and `#custom-generate-btn` already exist with `role="status" aria-live="polite"`).

## Open copy note

- `#custom-gen-status` displays the exact requested text `"sleeping..."`.
- `#custom-generate-btn` displays `"Sleeping..."` to match the Title Case convention of `"Refining..."`, `"Generating..."`, and `"Repairing..."`. (If lowercase `"sleeping..."` is preferred on the button too, this is a one-line swap in `src/custom-shader-panel.js`.)

## Steps

1. Write / update unit tests first (see [custom-avatar-sleeping-status-tdd.plan.md](./custom-avatar-sleeping-status-tdd.plan.md)).
2. Update `src/llm/shader-llm-client.js`:
   - Extend `LlmRequestPacer.waitBeforeRequest(signal = null, onWaitStart = null)` to invoke `onWaitStart(remaining)` at most once per call, strictly when `remaining > 0` right before `await sleepFn(remaining, signal)`. Never call it when `pauseMs <= 0`, `lastResponseAt === null`, `remaining <= 0`, or `signal?.aborted`.
   - Extend `executeLlmRequest` to accept optional `onWaitStart = null` and `onRequestStart = null`:
     - Pass `onWaitStart` to `pacer.waitBeforeRequest(signal, onWaitStart)`.
     - After `waitBeforeRequest` resolves truthy and `!signal?.aborted`, invoke `onRequestStart?.()` right before `fetchFn(...)`.
     - If aborted during the pause, return `ABORTED` without invoking `onRequestStart`.
     - `CONFIG_ERROR` returns before `waitBeforeRequest`, so neither callback fires on invalid config.
   - Add optional `onStageChange = null` to `refineShaderPrompt` and pass `onWaitStart: () => onStageChange?.("sleeping")` and `onRequestStart: () => onStageChange?.("refining")` into `executeLlmRequest`.
   - Update `generateShader`:
     - Remove the premature `onStageChange?.("refining")` and `onStageChange?.("generating")` calls that currently fire before `waitBeforeRequest`.
     - Forward `onStageChange` into `refineShaderPrompt`.
     - For Stage 2 / repair, compute `const requestStage = repairContext ? "repairing" : "generating";` and pass `onWaitStart: () => onStageChange?.("sleeping")` and `onRequestStart: () => onStageChange?.(requestStage)` into `executeLlmRequest`.
   - Update JSDoc typedefs (`LlmRequestPacer`, `RefineShaderPromptParams`, `GenerateShaderParams`) to include `"sleeping"` and `"repairing"`.
3. Update `src/extension/webext-api.js`:
   - Add `"sleeping"` to the `CustomGenStatus` JSDoc typedef and `CUSTOM_GEN_STATUSES` array so `sanitizeCustomGenState` preserves `"sleeping"`.
4. Update `src/custom-shader-panel.js`:
   - Update JSDoc (`DirectLlmRunnerOptions`, `DirectLlmRunner`) so `onStageChange` accepts `"refining" | "sleeping" | "generating" | "repairing"` and `repair(...)` accepts optional `onStageChange`.
   - In `createDirectLlmRunner`:
     - In `generate(...)`, pass `onStageChange: callOnStageChange ?? onStageChange` to both the initial `generateShaderFn` call and the automatic `INVALID_GLSL` repair `generateShaderFn` call.
     - In `repair(...)`, accept optional `onStageChange` and pass `onStageChange: callOnStageChange ?? onStageChange` to `generateShaderFn`.
   - In `createCustomShaderPanel`:
     - Add `genState.status === "sleeping"` to `isBusy()`.
     - In `syncUI()`:
       - Map `genState.status === "sleeping"` to `"Sleeping..."` on `el.generateBtn` and `"sleeping..."` on `el.genStatusEl`.
       - Because `isBusy()` is true, `generateBtn.disabled = true`, `cancelBtn.hidden = false`, and `revertBtn.hidden = true` automatically hold during the pause.
     - In `setGenState(next)`:
       - For `genState.status === "sleeping"`, update `activeRequestId = genState.requestId` only when `genState.requestId` is non-empty and either `!activeRequestId` or `!genState.requestId.startsWith(`${activeRequestId}-r`)`. This keeps popup-reopen-during-sleep working while preventing GPU repair child IDs (`<requestId>-r1`, `<requestId>-r2`) from falsely marking `compileAndPromoteCandidate` as superseded.
5. Update `extension/background.js`:
   - Pass `onStageChange: persistStage` to `generateShader` for both `GENERATE_CUSTOM_SHADER` and `REPAIR_CUSTOM_SHADER` (replacing `isRepair ? null : persistStage`).
   - Also pass `onStageChange: persistStage` to the automatic `INVALID_GLSL` repair `generateShader` call, and `await stageSaveChain` after that repair call so no queued `"sleeping"` or `"repairing"` storage write can overwrite the subsequent `"ready"`, `"idle"`, or `"error"` state.
6. Update `index.html`:
   - Extract a small `applyPwaStage(stage)` helper for `customPanel` that updates `customGenState` and calls `customPanel.setGenState` + `customPanel.syncUI` whenever the current status is one of `"refining"`, `"sleeping"`, `"generating"`, or `"repairing"` (so transitions out of `"sleeping"` and during `"repairing"` are not dropped, while a cancelled `"idle"` state is never overwritten).
   - Pass `onStageChange: applyPwaStage` to both `llmRunner.generate(...)` and `llmRunner.repair(...)`.
7. Rebuild generated extension bundles (`./build.sh`) so `extension/lib/` reflects the updated `src/` modules before testing.

## Files / areas likely to be touched

- `src/llm/shader-llm-client.js`
- `src/extension/webext-api.js`
- `src/custom-shader-panel.js`
- `extension/background.js`
- `index.html`
- `tests/shader-llm-client.test.js`
- `tests/webext-api.test.js`
- `tests/custom-shader-panel.test.js`
- `tests/popup-controller.test.js`
- `tests/firefox-extension.test.js`
- `tests/shader-contract.test.js`

## Verification

- **Unit tests (run manually by Luke after `./build.sh`):**
  - `./test.sh` (covers all modified test files above plus `tests/src-jsdoc-contract.test.js` and `tests/accessibility.test.js`)
- **Formatting / lint:**
  - `./format.sh --check`
- **Manual checks:**
  - **PWA (`index.html`):** Open the Custom tab, generate an avatar, and verify `#custom-gen-status` transitions `Refining avatar prompt for GLSL...` -> `sleeping...` (during the 1.5s pause) -> `Generating GLSL shader via LLM...`, and if a repair triggers, `sleeping...` -> `Repairing GLSL compile errors...`. Confirm clicking Cancel while `"sleeping..."` aborts cleanly without sending the next request.
  - **Extension popup (`extension/`):** Rebuild with `./build-extension.sh`, reload the unpacked extension, generate a custom avatar, and verify `"sleeping..."` appears between steps — including if the popup is closed and reopened mid-pause.

## Risks / pitfalls to watch

- **Repair child `requestId` staleness:** `compileAndPromoteCandidate` sends `${currentRequestId}-r${attempt}` to `requestRepair` while tracking `activeRequestId = currentRequestId`. If `setGenState` overwrites `activeRequestId` with the `-r1` ID when `"sleeping"` arrives over `storage.onChanged`, `compileAndPromoteCandidate` would falsely treat its own repair as superseded. Guarding `setGenState` with `!genState.requestId.startsWith(`${activeRequestId}-r`)` avoids this.
- **PWA stage guard dropping post-sleep transitions:** `index.html` previously only applied stage updates when `current.status === "refining" || current.status === "generating"`. Failing to include `"sleeping"` and `"repairing"` in that guard would freeze the UI on `"sleeping..."` permanently.
- **Background storage write ordering:** `extension/background.js` queues `persistStage` onto `stageSaveChain`. Awaiting `stageSaveChain` after the `INVALID_GLSL` auto-repair prevents a late `"sleeping"` write from overwriting `"ready"` or `"error"`.
- **No spurious `"sleeping..."` flash:** When no cooldown is needed (cold pacer, `minPauseMs: 0`, or >=1.5s elapsed), `waitBeforeRequest` must never call `onWaitStart`.
