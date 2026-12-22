# Fix Empty Extension Error Banner Visibility — TDD Implementation Plan

> Specification / natural language plan: [fix-empty-extension-error-banner.plan.md](./fix-empty-extension-error-banner.plan.md)

## Goal

Implement [fix-empty-extension-error-banner.plan.md](./fix-empty-extension-error-banner.plan.md) using strict **Red -> Green -> Refactor** TDD so the extension's red error banner (`#popup-error` and `#options-error`) is completely hidden whenever there is no active error message, ignores blank/whitespace-only messages, and reliably displays and clears real errors across popup and options views.

## Scope

### In Scope

- **CSS & HTML hidden contract** (`extension/popup.css`, `tests/extension-package.test.js`): Enforce `.error-banner[hidden] { display: none; }` alongside HTML `hidden` defaults on `#popup-error` and `#options-error`.
- **Popup error banner behavior** (`src/extension/popup-controller.js`, `tests/popup-controller.test.js`): Initialize hidden state on `init()`, trim and suppress empty/whitespace-only error messages in `showError()`, and verify show/clear lifecycle.
- **Options page error banner behavior** (`extension/options.js`, `tests/firefox-extension.test.js`): Initialize hidden state on `initOptions()`, trim and suppress empty/whitespace-only error messages in `showError()`, and verify show/clear lifecycle.
- **Extension bundle synchronization** (`extension/lib/extension/popup-controller.js`, `dist/`): Rebuild extension outputs with `./build-extension.sh` so synced `lib/` and packaged artifacts stay consistent.

### Out of Scope

- Visual redesign of `.error-banner` when an error is visible.
- Unrelated CSS/JS refactoring in `extension/popup.css`, `src/extension/popup-controller.js`, or `extension/options.js`.
- Standalone PWA error overlay (`index.html`, `dist/pwa/`).

---

## Requirements Traceability Matrix

| ID | Requirement / Behavior | TDD Phase | Source File(s) | Target Test File(s) |
| --- | --- | --- | --- | --- |
| `ERR-1` | `#popup-error` and `#options-error` default to `hidden` in HTML and `.error-banner[hidden]` sets `display: none` in CSS | Phase 1 | `extension/popup.css` | `tests/extension-package.test.js` |
| `ERR-2` | Popup error banner starts hidden on `init()`, reveals on real errors, clears/re-hides on recovery, and stays hidden for whitespace-only messages | Phase 2 | `src/extension/popup-controller.js` | `tests/popup-controller.test.js` |
| `ERR-3` | Options error banner starts hidden on `initOptions()`, reveals on real errors, clears/re-hides on recovery, and stays hidden for whitespace-only messages | Phase 3 | `extension/options.js` | `tests/firefox-extension.test.js` |
| `ERR-4` | `extension/lib/extension/popup-controller.js` and extension build artifacts remain synced with `src/` and `extension/` | Phase 4 | `extension/lib/extension/popup-controller.js` | `tests/extension-package.test.js` |

---

## TDD Workflow & Harness Rules

1. **Red**: Add failing deterministic `Deno.test` assertions for each phase's happy and sad/edge paths before editing production files.
2. **Green**: Apply the smallest production edit needed to satisfy the tested behavior while matching existing codebase patterns.
3. **Refactor**: Keep comments minimal and intent-focused; do not add file header comments to any file, and remove any existing header comment if a modified file has one.
4. **Manual Test Execution**: Per Luke's Coding Harness, do **not** run `deno test` / `./test.sh` automatically; report the updated test file paths so Luke runs them manually.

---

## Ordered Phased TDD Implementation Steps

### Phase 1: Error Banner CSS & HTML Hidden Contract (`ERR-1`)
**Target Source**: `extension/popup.css`
**Target Tests**: `tests/extension-package.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `extension/popup.html` declares `#popup-error` with `class="error-banner"`, `role="alert"`, and the `hidden` attribute.
  - Assert `extension/options.html` declares `#options-error` with `class="error-banner"`, `role="alert"`, and the `hidden` attribute.
  - Assert `extension/popup.css` contains a `.error-banner[hidden]` rule setting `display: none` after `.error-banner` (so author `display: flex` cannot override `[hidden]`).
- **Sad / regression guard**:
  - Confirm that when `.error-banner` sets `display: flex`, a matching `.error-banner[hidden]` `display: none` rule appears later in `extension/popup.css` (checking rule order via index comparison so a reordered rule cannot silently break hiding).

#### Green — Implementation Changes
- In `extension/popup.css`, immediately after `.error-banner { ... }`, add:
  ```css
  .error-banner[hidden] {
    display: none;
  }
  ```

---

### Phase 2: Popup Error Banner Lifecycle & Edge Cases (`ERR-2`)
**Target Source**: `src/extension/popup-controller.js`
**Target Tests**: `tests/popup-controller.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - After normal `await env.ctrl.init()`, assert `env.elements.get("popup-error").hidden === true`, `env.elements.get("popup-error-text").textContent === ""`, and `env.elements.get("permission-setup-btn").hidden === true`.
  - When an error occurs (e.g., clicking `custom-generate-btn` with an empty prompt, or a `NotAllowedError` on `test-mic-btn`), assert `popup-error.hidden === false` and `popup-error-text.textContent` contains the message.
  - When a clearing action succeeds (e.g., clicking `custom-reset-glsl-btn` or toggling `test-mic-btn` off), assert `popup-error.hidden === true`, `popup-error-text.textContent === ""`, and `permission-setup-btn.hidden === true`.
- **Sad / edge paths**:
  - When a failing capture or engine callback produces a whitespace-only error message (e.g., `cameraCaptureFactory` returns `{ ok: false, error: "   " }`), assert `popup-error.hidden === true` and `popup-error-text.textContent === ""` (no blank red error box).
  - When `engineFactory` throws during `init()`, assert `popup-error.hidden === false` and `popup-error-text.textContent` still reports `"WebGL2 preview unavailable: ..."` (calling `showError("")` early in `init()` must not suppress genuine startup failures).

#### Green — Implementation Changes
- In `src/extension/popup-controller.js`:
  - Update `showError(msg, opts = {})` to normalize `const text = typeof msg === "string" ? msg.trim() : "";` and branch on `if (!text)` to hide `el.errorBox`, clear text, and hide `el.permissionSetupBtn`; otherwise set `el.errorBox.hidden = false` and assign `text`.
  - Call `showError("")` in `init()` before `try { engine = engineFactory(...) }`.

---

### Phase 3: Options Page Error Banner Lifecycle & Edge Cases (`ERR-3`)
**Target Source**: `extension/options.js`
**Target Tests**: `tests/firefox-extension.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Immediately after `loadOptionsHarness()` finishes `initOptions()`, assert `h.elements.get("options-error").hidden === true` and `h.elements.get("options-error").textContent === ""`.
  - After triggering an error (e.g., invalid endpoint URL on `llm-save-btn`), assert `options-error.hidden === false` and `options-error.textContent` is populated; then after clicking `llm-clear-key-btn`, assert `options-error.hidden === true` and `options-error.textContent === ""`.
- **Sad / edge paths**:
  - When a host permission failure returns a whitespace-only error string (e.g., `permissionError: "   "`), verify the fallback message or trimmed handling never renders a visible empty error banner (`options-error.hidden === false` implies `options-error.textContent.trim().length > 0`).

#### Green — Implementation Changes
- In `extension/options.js`:
  - Update `showError(msg)` to normalize `const text = typeof msg === "string" ? msg.trim() : "";`, hiding and clearing `errorEl` when `!text` and showing `text` otherwise.
  - Call `showError("")` at startup in `initOptions()`.

---

### Phase 4: Rebuild & Sync Extension Artifacts (`ERR-4`)
**Target Artifacts**: `extension/lib/extension/popup-controller.js`, `dist/{cws,firefox,safari}`
**Target Tests**: `tests/extension-package.test.js` (`extension/lib/ modules stay synced with src/`)

#### Steps
- Run `./build-extension.sh extension` (or `./build-extension.sh --no-xcode` to refresh CWS, Firefox, and Safari bundles) so `extension/lib/extension/popup-controller.js` matches `src/extension/popup-controller.js` and all packaged targets include the updated `popup.css`, `options.js`, and `popup-controller.js`.

---

## Files & Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `extension/popup.css` | Edit | Add `.error-banner[hidden] { display: none; }` |
| `src/extension/popup-controller.js` | Edit | Normalize whitespace-only messages in `showError()` and call `showError("")` in `init()` |
| `extension/lib/extension/popup-controller.js` | Rebuild | Synced copy produced by `scripts/build-extension.js` |
| `extension/options.js` | Edit | Normalize whitespace-only messages in `showError()` and call `showError("")` in `initOptions()` |
| `tests/extension-package.test.js` | Edit | Contract tests for HTML `hidden` attributes and `.error-banner[hidden]` CSS rule order |
| `tests/popup-controller.test.js` | Edit | Unit tests for popup error banner init, show, clear, startup failure, and whitespace-only edge case |
| `tests/firefox-extension.test.js` | Edit | Unit tests for options error banner init, show, clear, and whitespace-only edge case |

---

## Verification

### Automated Tests (run manually by Luke)

```bash
./test.sh --check tests/extension-package.test.js tests/popup-controller.test.js tests/firefox-extension.test.js
```

Full suite:

```bash
./test.sh --check
```

### Manual Browser Checks

1. Open the extension popup with no errors: confirm no red error area is visible.
2. Trigger an error in the popup (e.g., blank Custom prompt -> **Generate Avatar**), confirm the red error banner displays the message, then clear it and confirm the banner disappears completely.
3. Open **Setup & Privacy** (`options.html`): confirm no red error area is visible on load, trigger an invalid endpoint URL error, confirm it displays, then clear/fix it and confirm the red area disappears completely.
