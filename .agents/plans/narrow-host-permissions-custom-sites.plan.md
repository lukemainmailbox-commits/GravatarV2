# Narrow Host Permissions & Persistent Custom Call Sites Plan

## Goal

Eliminate the Chrome Web Store **Broad Host Permissions** warning by replacing `https://*/*` in static `content_scripts.matches` with an explicit allowlist of major WebRTC video-call platforms, while adding `"activeTab"` + `"scripting"` permissions and persistent on-demand per-site activation (**"Enable on `<host>`"** in the popup and **Custom Call Sites** management in Setup & Privacy) backed by `optional_host_permissions` and `scripting.registerContentScripts()`.

## Background & Problem Statement

- Currently `extension/manifest.json` declares `https://*/*` in both `content_scripts[].matches` (which triggers the Chrome Web Store **Broad Host Permissions** review flag and the install-time *"Read and change all your data on all websites"* warning) and `optional_host_permissions`.
- `activeTab` alone cannot replace `document_start` injection on already-loaded call apps because it only grants temporary access after a user clicks the extension icon and resets on reload.
- Option 2 combines an explicit built-in `content_scripts[].matches` allowlist for major call apps with runtime single-origin permission requests (`permissions.request`) and persistent `document_start` dynamic content script registration (`scripting.registerContentScripts`) for any unlisted HTTPS call site.

## Scope

### In Scope

- **`extension/manifest.json`**:
  - Update `permissions` from `["storage"]` to `["storage", "activeTab", "scripting"]`:
    - `activeTab` exposes `tab.url` on unlisted tabs when the toolbar popup opens without requesting the broader `"tabs"` permission.
    - `scripting` enables persistent `document_start` dynamic content script registration for user-added custom sites.
  - Keep `optional_host_permissions: ["https://*/*", "http://localhost/*", "http://127.0.0.1/*"]` for on-demand per-site call activation and custom BYOK/local LLM endpoints.
  - Replace `content_scripts[].matches` for both `MAIN` (`page-bridge.js`) and `ISOLATED` (`content-script.js`) scripts with the 13 explicit built-in call-site patterns:
    1. `https://meet.google.com/*`
    2. `https://*.zoom.us/*`
    3. `https://app.slack.com/*`
    4. `https://teams.microsoft.com/*`
    5. `https://teams.live.com/*`
    6. `https://*.discord.com/*`
    7. `https://meet.jit.si/*`
    8. `https://app.gather.town/*`
    9. `https://*.webex.com/*`
    10. `https://*.whereby.com/*`
    11. `https://webrtc.github.io/*`
    12. `http://localhost/*`
    13. `http://127.0.0.1/*`
- **`src/extension/webext-api.js`** (synced to `extension/lib/extension/webext-api.js`):
  - Update `CALL_SITE_ORIGINS` to the 13 explicit built-in call-site patterns so Firefox's **Grant Call Site Access** button also uses least-privilege built-in patterns rather than `https://*/*`.
  - Add exported constants:
    - `CUSTOM_CALL_SITES_STORAGE_KEY = "shaderAvatarCustomSites"` (stored strictly in `storage.local`, kept separate from LLM endpoint origins so granting an LLM API host never injects content scripts into `api.openai.com` or `generativelanguage.googleapis.com`).
    - `CUSTOM_MAIN_SCRIPT_ID = "shader-avatar-custom-main"`
    - `CUSTOM_ISOLATED_SCRIPT_ID = "shader-avatar-custom-isolated"`
  - Update `queryActiveTabStatus(root)` to declare `tabUrl` and `tabId` before the `try` block and preserve both on `not-injected` responses (`{ available: false, injected: false, reason: "not-injected", status: null, tabUrl, tabId }`), and include `tabId` in `"ok"` responses.
  - Add JSDoc-documented helpers (matching `tests/src-jsdoc-contract.test.js`):
    - `normalizeCallSiteOriginPattern(rawUrl)`: validates `https://` or `http://localhost` / `http://127.0.0.1`, rejects restricted browser schemes (`chrome:`, `chrome-extension:`, `moz-extension:`, `edge:`, `about:`, `file:`, `data:`) and browser web store domains (`chromewebstore.google.com`, `chrome.google.com/webstore`, `addons.mozilla.org`), and returns `{ ok: true, originPattern, hostLabel }` or `{ ok: false, error }`.
    - `isBuiltInCallSiteOrigin(originPattern)`: checks whether a normalized origin pattern (e.g., `https://us02web.zoom.us/*`, `https://meet.google.com/*`) is already matched by `CALL_SITE_ORIGINS` (supporting wildcard subdomain patterns such as `https://*.zoom.us/*`).
    - `sanitizeCustomCallSites(raw)`: deduplicates, normalizes, caps list length (max 50), and excludes built-in origins.
    - `loadCustomCallSites(root)` / `saveCustomCallSites(origins, root)`: reads/writes `CUSTOM_CALL_SITES_STORAGE_KEY` strictly in `storage.local`.
    - `hasCallSiteHostPermission(originPattern, root)`: checks `permissions.contains({ origins: [originPattern] })`.
    - `syncCustomCallSiteContentScripts(root)`: loads stored custom sites, intersects them with currently granted host permissions (`permissions.contains`), prunes revoked entries from `storage.local`, and registers/updates `CUSTOM_MAIN_SCRIPT_ID` (`js: ["page-bridge.js"]`, `world: "MAIN"`, `runAt: "document_start"`, `allFrames: true`, `persistAcrossSessions: true`) and `CUSTOM_ISOLATED_SCRIPT_ID` (`js: ["content-script.js"]`, `world: "ISOLATED"`, `runAt: "document_start"`, `allFrames: true`, `persistAcrossSessions: true`) via `scripting.registerContentScripts` / `scripting.unregisterContentScripts`. Falls back gracefully on older Safari 16.4 where `world: "MAIN"` may throw by still registering the `ISOLATED` script so `content-script.js` fallback injection continues to work. Unregisters both IDs cleanly when zero custom origins remain.
    - `enableCustomCallSite(rawUrlOrOrigin, root)`: **synchronously** calls `api.permissions.request({ origins: [originPattern] })` inside the caller's user gesture turn (before any `await`), then on grant saves to `storage.local` (if not a built-in site) and calls `syncCustomCallSiteContentScripts(root)`. Returns `{ ok, granted, origin, hostLabel, isBuiltIn, standalone, error? }`.
    - `removeCustomCallSite(originPattern, root)`: removes the origin from `storage.local`, re-syncs dynamic content scripts, and revokes the host permission via `permissions.remove({ origins: [originPattern] })` **only if** that origin does not match the currently configured LLM endpoint in `loadLlmConfig(root)`.
- **`extension/background.js`**:
  - Reconcile dynamic custom call-site scripts via `syncCustomCallSiteContentScripts()` on `runtime.onInstalled`, `runtime.onStartup`, `permissions.onRemoved` (so revoking a site in `chrome://extensions` cleans up storage and script registrations), and on runtime message `SYNC_CUSTOM_CALL_SITES`.
- **`extension/popup.html`, `extension/popup.css`, `src/extension/popup-controller.js`** (synced to `extension/lib/extension/popup-controller.js`):
  - Add a compact `#site-access-bar` (default `hidden`, with `.site-access-bar[hidden] { display: none; }` placed after `.site-access-bar` in `extension/popup.css`) inside `.popup-sticky-top` directly below `#popup-status`, containing `#site-access-btn`.
  - Update `refreshTabStatus()`:
    - When `res.injected === true`: hide `#site-access-bar`.
    - When `res.reason === "not-injected"` and `normalizeCallSiteOriginPattern(res.tabUrl)` succeeds:
      - Check `hasCallSiteHostPermission(originPattern, root)`:
        - If **not** granted: show `#site-access-bar`, set `#site-access-btn` label to `Enable on ${hostLabel}` (mode `"enable"`), and set status to `Site access not enabled for ${hostLabel}`.
        - If **already** granted (e.g., built-in or previously enabled tab that was already open): show `#site-access-bar`, set `#site-access-btn` label to `Reload Tab` (mode `"reload"`), and set status to `Reload ${hostLabel} to activate avatar`.
    - When restricted/non-web URL or standalone preview: keep `#site-access-bar` hidden.
  - Wire `#site-access-btn` click handler with an in-flight guard (`siteAccessBusy` + `disabled = true`) to prevent double-taps:
    - In `"enable"` mode: call `enableCustomCallSite(pendingOrigin, root)` synchronously (no `await` before the call). On grant, switch button to `"reload"` mode (`Reload Tab`) and update status to `Enabled for ${hostLabel} — reload tab to activate`. On denial/error, show clear feedback and allow retry.
    - In `"reload"` mode: call `api.tabs.reload(pendingTabId)` (when available) and update status (`Reloading ${hostLabel}...`).
- **`extension/options.html`, `extension/options.js`**:
  - Add a **Custom Call Sites** section (inside `#permissions` or immediately after it) with:
    - Accessible `<label for="custom-site-input">Custom Call Site URL</label>` and `<input id="custom-site-input" type="url" placeholder="https://calls.example.com" />`
    - `<button id="add-custom-site-btn">Add Site</button>` (with in-flight disable guard)
    - `<div id="custom-sites-status" role="status" aria-live="polite"></div>`
    - `<ul id="custom-sites-list">` rendered strictly via DOM APIs (`createElement` + `textContent`, zero `innerHTML`) showing each enabled origin and a **Remove** button.
  - Keep `#grant-site-access-btn` requesting the 13 built-in `CALL_SITE_ORIGINS` (primarily for Firefox onboarding).
- **`scripts/package-cws.js`**:
  - Extend `auditExtensionForCws()` to reject broad wildcard patterns (`https://*/*`, `http://*/*`, `*://*/*`, `<all_urls>`) in `content_scripts[].matches` so broad static host permissions cannot regress.
- **Documentation & Store Copy**:
  - Update `store/STORE_LISTING.md` (Permission Justifications for `storage`, `activeTab`, `scripting`, `optional_host_permissions`, and explicit `content_scripts` sites; note on-demand "Enable on this site" for custom/self-hosted portals).
  - Update `store/PRIVACY_POLICY.md`, `store/privacy-policy.html`, `privacy.html`, `PUBLISHING.md`, `INSTALL.md`, `docs.html`, and `README.md` to reflect the narrowed static allowlist plus on-demand custom call-site permissions.
- **Build & Artifact Rebuild**:
  - Rebuild `extension/lib/` and `dist/{cws,firefox,safari}` via `./build-extension.sh` (or `./build-extension.sh --no-xcode` when skipping Xcode conversion).
  - Rebuild `dist/pwa/` via `./build-pwa.sh` (since `privacy.html` and `docs.html` are staged into `dist/pwa/`).
- **Automated Tests** (written only — Luke runs them manually):
  - Update `tests/extension-package.test.js`, `tests/cws-package.test.js`, `tests/firefox-extension.test.js`, `tests/webext-api.test.js`, `tests/popup-controller.test.js`, and `tests/src-jsdoc-contract.test.js`.

### Out of Scope

- Removing `https://*/*` from `optional_host_permissions` (required so users can enable arbitrary unlisted HTTPS call sites and custom BYOK LLM proxy URLs at runtime).
- Changing Safari's `web_accessible_resources` match patterns in `scripts/build-safari.js` (needed so Safari 16.4–17.x fallback injection continues to work on dynamically enabled custom HTTPS sites).
- Automatic forced tab reload without user consent (user explicitly clicks **Reload Tab** so active calls or unsaved work are never disrupted).
- Refactoring unrelated shader, audio, camera, or LLM client logic.

---

## Ordered Implementation Steps

1. **Manifest & CWS Audit Guardrails**:
   - Update `extension/manifest.json` (`permissions` and explicit 13-pattern `content_scripts[].matches`).
   - Update `auditExtensionForCws()` in `scripts/package-cws.js` to reject broad wildcard match patterns in `content_scripts[].matches`.
2. **WebExtension API Helpers (`src/extension/webext-api.js`)**:
   - Update `CALL_SITE_ORIGINS` to the 13 explicit built-in patterns.
   - Add `CUSTOM_CALL_SITES_STORAGE_KEY`, `CUSTOM_MAIN_SCRIPT_ID`, and `CUSTOM_ISOLATED_SCRIPT_ID`.
   - Preserve `tabUrl` and `tabId` in `queryActiveTabStatus()` on both `"ok"` and `"not-injected"` outcomes.
   - Implement `normalizeCallSiteOriginPattern`, `isBuiltInCallSiteOrigin`, `sanitizeCustomCallSites`, `loadCustomCallSites`, `saveCustomCallSites`, `hasCallSiteHostPermission`, `syncCustomCallSiteContentScripts`, `enableCustomCallSite`, and `removeCustomCallSite`.
3. **Background Service Worker Sync (`extension/background.js`)**:
   - Wire `syncCustomCallSiteContentScripts()` to `runtime.onInstalled`, `runtime.onStartup`, `permissions.onRemoved`, and runtime message `SYNC_CUSTOM_CALL_SITES`.
4. **Popup "Enable on `<host>`" & "Reload Tab" Flow**:
   - Add `#site-access-bar` and `#site-access-btn` to `extension/popup.html` and style with `.site-access-bar[hidden] { display: none; }` in `extension/popup.css`.
   - Update `refreshTabStatus()` and wire `#site-access-btn` in `src/extension/popup-controller.js` with synchronous permission request, reload action, and double-tap protection.
5. **Options Page Custom Call Sites Management**:
   - Add the **Custom Call Sites** UI in `extension/options.html` and DOM-safe add/list/remove handlers in `extension/options.js`.
   - Verify `#grant-site-access-btn` uses the updated built-in `CALL_SITE_ORIGINS`.
6. **Docs, Privacy Policy & Store Copy**:
   - Update `store/STORE_LISTING.md`, `store/PRIVACY_POLICY.md`, `store/privacy-policy.html`, `privacy.html`, `PUBLISHING.md`, `INSTALL.md`, `docs.html`, and `README.md`.
7. **Rebuild Artifacts & Update Tests**:
   - Rebuild extension bundles (`./build-extension.sh` or `--no-xcode`) and PWA bundle (`./build-pwa.sh`).
   - Update `tests/extension-package.test.js`, `tests/cws-package.test.js`, `tests/firefox-extension.test.js`, `tests/webext-api.test.js`, `tests/popup-controller.test.js`, and `tests/src-jsdoc-contract.test.js` without executing tests automatically.

---

## Files & Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `extension/manifest.json` | Edit | Add `activeTab` and `scripting`; replace broad `content_scripts[].matches` with 13 explicit call-site patterns |
| `scripts/package-cws.js` | Edit | Reject broad wildcards (`https://*/*`, `http://*/*`, `*://*/*`, `<all_urls>`) in `content_scripts[].matches` |
| `src/extension/webext-api.js` | Edit | Narrow `CALL_SITE_ORIGINS`, preserve `tabUrl`/`tabId` in `queryActiveTabStatus`, add custom call-site normalization, storage, sync, enable, and remove helpers |
| `extension/lib/extension/webext-api.js` | Rebuild | Synced from `src/extension/webext-api.js` |
| `extension/background.js` | Edit | Sync dynamic custom scripts on install, startup, `permissions.onRemoved`, and `SYNC_CUSTOM_CALL_SITES` |
| `extension/popup.html` | Edit | Add `#site-access-bar` and `#site-access-btn` inside `.popup-sticky-top` |
| `extension/popup.css` | Edit | Style `.site-access-bar` and `.site-access-bar[hidden] { display: none; }` |
| `src/extension/popup-controller.js` | Edit | Show **Enable on `<host>`** or **Reload Tab** from `refreshTabStatus()`, wire synchronous enable & reload with double-tap guard |
| `extension/lib/extension/popup-controller.js` | Rebuild | Synced from `src/extension/popup-controller.js` |
| `extension/options.html` | Edit | Add **Custom Call Sites** input, add button, status line, and list |
| `extension/options.js` | Edit | Wire DOM-safe add/list/remove handlers for custom call sites |
| `store/STORE_LISTING.md` | Edit | Update permission justifications and explicit site-access guidance |
| `store/PRIVACY_POLICY.md` | Edit | Reflect explicit built-in sites + on-demand custom call-site permissions |
| `store/privacy-policy.html` | Edit | Keep store HTML privacy policy aligned |
| `privacy.html` | Edit | Keep public PWA privacy policy aligned |
| `PUBLISHING.md` | Edit | Update CWS review notes and Firefox testing instructions |
| `INSTALL.md` | Edit | Document enabling custom call sites in popup and Setup & Privacy |
| `docs.html` | Edit | Update Permissions table and troubleshooting steps |
| `README.md` | Edit | Note narrowed static allowlist + on-demand custom call sites |
| `dist/{cws,firefox,safari}/` | Rebuild | Rebuilt extension artifacts and release manifests |
| `dist/pwa/` | Rebuild | Restaged PWA bundle with updated `privacy.html` and `docs.html` |
| `tests/extension-package.test.js` | Edit | Verify narrowed manifest, `activeTab`/`scripting`, `#site-access-bar` CSS/HTML, and options Custom Call Sites markup |
| `tests/cws-package.test.js` | Edit | Verify CWS audit rejects broad `content_scripts[].matches` wildcards and updated store docs |
| `tests/firefox-extension.test.js` | Edit | Verify `background.js` sync listeners, `options.js` custom call-site CRUD, and built-in `CALL_SITE_ORIGINS` request |
| `tests/webext-api.test.js` | Edit | Test origin normalization, built-in matching, `queryActiveTabStatus`, storage, dynamic script sync/fallback, sync enable, and LLM-safe removal |
| `tests/popup-controller.test.js` | Edit | Test popup **Enable on `<host>`**, **Reload Tab**, restricted tabs, denial feedback, and double-tap guard |
| `tests/src-jsdoc-contract.test.js` | Edit | Register newly exported `webext-api.js` constants, typedefs, and helpers |

---

## Edge Cases Explicitly Handled

- **User-gesture requirement (Chrome/Firefox)**: `enableCustomCallSite()` invokes `api.permissions.request()` synchronously before any `await` so browser permission prompts are never blocked.
- **Restricted URLs & store domains**: `chrome://`, `chrome-extension://`, `moz-extension://`, `edge://`, `about:`, `file://`, `data:`, `chromewebstore.google.com`, `chrome.google.com/webstore`, and `addons.mozilla.org` are rejected cleanly and `#site-access-bar` stays hidden.
- **Double-taps & in-flight requests**: `#site-access-btn` and `#add-custom-site-btn` disable while a permission request or script sync is running to prevent duplicate prompts/writes.
- **Already-open permitted tab**: If a built-in or previously enabled tab is open without the script injected yet, the popup shows **Reload Tab** instead of re-prompting for permissions.
- **Shared origin with custom LLM endpoint**: Removing a custom call site unregisters its dynamic content scripts while preserving the host permission if it matches the currently configured LLM endpoint in `loadLlmConfig(root)`.
- **External revocation (`chrome://extensions`)**: `permissions.onRemoved` (and reconciliation inside `syncCustomCallSiteContentScripts()`) prunes revoked custom origins from `storage.local` and unregisters stale dynamic scripts.
- **Safari 16.4 `world: "MAIN"` compatibility**: If registering `CUSTOM_MAIN_SCRIPT_ID` with `world: "MAIN"` throws, the `ISOLATED` script is still registered so `content-script.js` fallback injection continues to work.
- **Input normalization & built-in deduplication**: Paths and query strings (e.g., `https://calls.example.com/room/123?foo=bar`) normalize to `https://calls.example.com/*`; built-in sites (including wildcard matches like `https://us02web.zoom.us/*`) are recognized and not duplicated into custom storage/scripts; denied permission prompts surface clear feedback and allow retry.

---

## Verification

### Automated Checks (run manually by Luke)

```bash
deno fmt --check
deno lint
deno check src/*.js src/shaders/*.js src/llm/*.js src/extension/*.js scripts/*.js
./test.sh --check
```

### Manual Browser Verification

1. Load the rebuilt unpacked extension in Chrome and confirm `chrome://extensions` no longer shows the broad *"Read and change all your data on all websites"* install-time warning.
2. Open a built-in call site (e.g., `https://meet.google.com` or `https://webrtc.github.io/samples/src/content/getusermedia/gum/`) and verify automatic `document_start` injection with no extra prompt.
3. Open an unlisted HTTPS site (not in the 13 built-in patterns), open the toolbar popup, confirm **Enable on `<host>`** appears, grant the single-origin prompt, confirm the button switches to **Reload Tab**, click it, and verify injection persists across page reloads and browser restarts.
4. Open a restricted page (`chrome://extensions` or Chrome Web Store) and confirm `#site-access-bar` remains hidden.
5. Open **Setup & Privacy** (`options.html`), add a custom call site URL with a path/query string, verify it normalizes to `https://<host>/*` in **Custom Call Sites**, confirm duplicate/invalid/restricted URLs are handled cleanly, and remove it to confirm revocation works (while leaving any matching LLM endpoint permission intact).
6. Smoke-test Firefox (verify **Grant Call Site Access** requests only the 13 built-in patterns) and Safari if shipping cross-browser builds.
