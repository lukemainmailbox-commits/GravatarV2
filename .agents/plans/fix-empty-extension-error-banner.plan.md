# Fix Empty Extension Error Banner Visibility Plan

## Goal

Ensure the browser extension's red error banner (`#popup-error` in the popup and `#options-error` in Setup & Privacy) stays completely hidden whenever there is no active error message, and only appears when a non-empty error is reported.

## Root Cause

1. **Author `display: flex` overrides the HTML `hidden` attribute (`extension/popup.css`)**:
   - `.error-banner` declares `display: flex; flex-direction: column; gap: 6px;` along with padding, border, and red background, but has no `.error-banner[hidden]` rule.
   - Because author stylesheet rules override the browser user-agent stylesheet's `[hidden] { display: none; }`, `<div id="popup-error" class="error-banner" role="alert" hidden>` (`extension/popup.html`) and `<div id="options-error" class="error-banner" role="alert" hidden></div>` (`extension/options.html`, which shares `popup.css`) always render as an empty red box on open and remain visible even after `showError("")` sets `.hidden = true`.
   - By contrast, `.preview-paused-badge[hidden]` and `.fs-exit-btn[hidden]` in `extension/popup.css` already declare explicit `display: none` rules to prevent this conflict.
2. **Blank / whitespace-only error strings and explicit init state (`src/extension/popup-controller.js`, `extension/options.js`)**:
   - `showError(msg)` checks `if (!msg)` rather than trimming the string, so a whitespace-only error string (e.g. `"   "`) would unhide an empty red banner.
   - Neither `createPopupController().init()` nor `initOptions()` calls `showError("")` on startup, leaving initial hidden state solely dependent on the static HTML attribute.

## Scope

### In Scope

- **`extension/popup.css`**: Add `.error-banner[hidden] { display: none; }` immediately after `.error-banner` so the HTML `hidden` attribute hides both `#popup-error` and `#options-error`.
- **`src/extension/popup-controller.js`**:
  - Normalize `msg` in `showError(msg, opts = {})` with `const text = typeof msg === "string" ? msg.trim() : "";` and treat empty/whitespace-only values as a clear/hide operation (`el.errorBox.hidden = true`, clear error text, hide `el.permissionSetupBtn`).
  - Call `showError("")` during `init()` before engine creation so `#popup-error` starts cleanly hidden while still allowing startup errors (e.g., WebGL2 failure) in the `catch` block to surface normally.
- **`extension/options.js`**:
  - Normalize `msg` in `showError(msg)` with `const text = typeof msg === "string" ? msg.trim() : "";` and treat empty/whitespace-only values as hidden/cleared.
  - Call `showError("")` during `initOptions()` so `#options-error` starts cleanly hidden.
- **Extension bundle sync**: Rebuild `extension/lib/extension/popup-controller.js` and extension distribution artifacts via `./build-extension.sh` (or `./build-extension.sh --no-xcode` when Xcode conversion is skipped) so `extension/lib/` and `dist/{cws,firefox,safari}` pick up the CSS and JS changes.
- **Automated Deno tests** (`tests/extension-package.test.js`, `tests/popup-controller.test.js`, `tests/firefox-extension.test.js`): Add deterministic happy-path and sad-path coverage for CSS/HTML hidden defaults, initial hidden state, error reveal, error clearing, and whitespace-only message suppression.

### Out of Scope

- Changing the visual styling (colors, padding, border, typography) of `.error-banner` when an actual error is displayed.
- Refactoring unrelated CSS rules, `.panel` / `.hidden` class toggling, or other elements in `extension/popup.css`.
- Modifying the standalone PWA (`index.html`, `sw.js`, `dist/pwa/`), whose `.error-overlay` already defaults to `display: none`.
- Changing error message copy or error handling flows beyond normalizing empty/whitespace-only strings in `showError`.

---

## Ordered Implementation Steps

1. **Fix CSS hidden rule (`extension/popup.css`)**:
   - Add `.error-banner[hidden] { display: none; }` directly below the `.error-banner` rule block so `[hidden]` always overrides `.error-banner`'s `display: flex`.
2. **Harden popup error banner state (`src/extension/popup-controller.js`)**:
   - In `showError(msg, opts = {})`, normalize `const text = typeof msg === "string" ? msg.trim() : "";`. When `!text`, hide `el.errorBox`, clear `el.errorText` (or `el.errorBox` fallback), and hide `el.permissionSetupBtn`. When non-empty, set `el.errorBox.hidden = false` and write `text`.
   - Call `showError("")` in `init()` prior to the `try { engine = engineFactory(...) }` block.
3. **Harden options page error banner state (`extension/options.js`)**:
   - In `showError(msg)`, normalize `const text = typeof msg === "string" ? msg.trim() : "";`. Hide and clear `errorEl` when `!text`; show and set `text` otherwise.
   - Call `showError("")` in `initOptions()`.
4. **Sync `extension/lib/` and rebuild extension targets**:
   - Run `./build-extension.sh extension` (or `./build-extension.sh --no-xcode` to refresh CWS, Firefox, and Safari bundles as well) so `extension/lib/extension/popup-controller.js` matches `src/extension/popup-controller.js` and packaged `popup.css` / `options.js` are up to date.
5. **Write automated tests** (without running them automatically — Luke runs tests manually):
   - Update `tests/extension-package.test.js` to assert `#popup-error` and `#options-error` include the `hidden` attribute in HTML and that `extension/popup.css` defines `.error-banner[hidden]` with `display: none`.
   - Update `tests/popup-controller.test.js` to verify `#popup-error` and `#permission-setup-btn` start hidden on normal `init()`, show on a real error (e.g. WebGL2 init failure or mic permission denial), clear and re-hide on subsequent clean actions, and remain hidden for whitespace-only error strings.
   - Update `tests/firefox-extension.test.js` to verify `#options-error` starts hidden on `initOptions()`, shows on error (e.g. invalid URL or denied permission), clears and re-hides on subsequent valid actions, and stays hidden for whitespace-only errors.

---

## Files & Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `extension/popup.css` | Edit | Add `.error-banner[hidden] { display: none; }` so `hidden` overrides `display: flex` |
| `src/extension/popup-controller.js` | Edit | Normalize whitespace-only messages in `showError()` and call `showError("")` on `init()` |
| `extension/lib/extension/popup-controller.js` | Rebuild | Synced from `src/extension/popup-controller.js` via `scripts/build-extension.js` |
| `extension/options.js` | Edit | Normalize whitespace-only messages in `showError()` and call `showError("")` on `initOptions()` |
| `tests/extension-package.test.js` | Edit | Assert `hidden` attribute on `#popup-error` / `#options-error` and `.error-banner[hidden]` CSS rule |
| `tests/popup-controller.test.js` | Edit | Test popup error banner initial hidden state, error display, clearing, and whitespace-only suppression |
| `tests/firefox-extension.test.js` | Edit | Test options error banner initial hidden state, error display, clearing, and whitespace-only suppression |

---

## Verification

### Automated Tests (run manually by Luke)

```bash
./test.sh --check tests/extension-package.test.js tests/popup-controller.test.js tests/firefox-extension.test.js
```

Or run the full suite:

```bash
./test.sh --check
```

### Manual Browser Verification

1. Reload the unpacked extension in Chrome/Edge/Brave (or Firefox/Safari) after rebuilding.
2. Click the **Shader Avatar** toolbar icon with no errors present:
   - Confirm no red error box appears above the status line and live preview.
3. Trigger an error (e.g., switch to **Custom**, leave the description blank, and click **Generate Avatar**, or enter invalid GLSL and click **Apply GLSL**):
   - Confirm the red error banner appears with the error message.
4. Resolve/clear the error (e.g., click **Reset Starter** or trigger a valid action):
   - Confirm the red error banner disappears completely (no residual red border or padding).
5. Open **Setup & Privacy** (`options.html`):
   - Confirm no red error box appears on load.
   - Trigger an invalid LLM endpoint error (e.g., `http://example.com/v1` + **Save & Grant Host Access**), confirm the red banner appears, then click **Clear API Key** (or save a valid endpoint) and confirm the red banner disappears completely.
