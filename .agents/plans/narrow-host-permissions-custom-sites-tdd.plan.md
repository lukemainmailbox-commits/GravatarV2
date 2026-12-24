# Narrow Host Permissions & Persistent Custom Call Sites — TDD Implementation Plan

> Specification / natural language plan: [narrow-host-permissions-custom-sites.plan.md](./narrow-host-permissions-custom-sites.plan.md)

## Goal

Implement [narrow-host-permissions-custom-sites.plan.md](./narrow-host-permissions-custom-sites.plan.md) using strict **Red -> Green -> Refactor** TDD so `extension/manifest.json` replaces broad static `https://*/*` content script matching with an explicit 13-pattern allowlist, enables persistent per-site opt-in via `"activeTab"` + `"scripting"` + `optional_host_permissions`, and exposes clean popup and options workflows for custom call sites.

## Scope

### In Scope

- Manifest narrowing (`storage`, `activeTab`, `scripting`, 13 explicit `content_scripts[].matches`) and CWS broad-wildcard audit rejection.
- `src/extension/webext-api.js` built-in `CALL_SITE_ORIGINS`, `tabUrl`/`tabId` preservation in `queryActiveTabStatus()`, origin normalization/matching, custom call-site storage, dynamic script sync (including Safari 16.4 `world: "MAIN"` fallback), synchronous `enableCustomCallSite()`, and LLM-safe `removeCustomCallSite()`.
- `extension/background.js` lifecycle sync on `runtime.onInstalled`, `runtime.onStartup`, `permissions.onRemoved`, and `SYNC_CUSTOM_CALL_SITES`.
- Popup **Enable on `<host>`** / **Reload Tab** bar and controller lifecycle (`extension/popup.html`, `extension/popup.css`, `src/extension/popup-controller.js`).
- Options page **Custom Call Sites** add/list/remove UI (`extension/options.html`, `extension/options.js`).
- Store copy, privacy policy, documentation updates, and extension + PWA bundle rebuilds.

### Out of Scope

- Removing `https://*/*` from `optional_host_permissions`.
- Changing Safari `web_accessible_resources` patterns in `scripts/build-safari.js`.
- Automatic forced tab reload without user click.
- Refactoring unrelated shader, audio, camera, or LLM modules.

---

## Requirements Traceability Matrix

| ID | Requirement / Behavior | TDD Phase | Source File(s) | Target Test File(s) |
| --- | --- | --- | --- | --- |
| `PERM-1` | Manifest declares `["storage", "activeTab", "scripting"]`, 13 explicit `content_scripts[].matches`, keeps `optional_host_permissions`, and CWS audit rejects broad static wildcards | Phase 1 | `extension/manifest.json`, `scripts/package-cws.js` | `tests/extension-package.test.js`, `tests/cws-package.test.js` |
| `PERM-2` | `CALL_SITE_ORIGINS` matches the 13 built-in patterns; `normalizeCallSiteOriginPattern`, `isBuiltInCallSiteOrigin`, and `sanitizeCustomCallSites` enforce validation, wildcard matching, deduplication, and caps; `queryActiveTabStatus` preserves `tabUrl` and `tabId` on `not-injected` and `ok` | Phase 2 | `src/extension/webext-api.js` | `tests/webext-api.test.js`, `tests/src-jsdoc-contract.test.js` |
| `PERM-3` | Custom call-site storage stays in `storage.local`; `syncCustomCallSiteContentScripts` prunes revoked grants, registers/unregisters `MAIN` + `ISOLATED` scripts, and falls back when `world: "MAIN"` throws; `enableCustomCallSite` requests synchronously; `removeCustomCallSite` preserves matching LLM endpoint permission | Phase 2 | `src/extension/webext-api.js` | `tests/webext-api.test.js`, `tests/src-jsdoc-contract.test.js` |
| `PERM-4` | Background worker syncs custom call-site scripts on `runtime.onInstalled`, `runtime.onStartup`, `permissions.onRemoved`, and `SYNC_CUSTOM_CALL_SITES` | Phase 3 | `extension/background.js` | `tests/firefox-extension.test.js` |
| `PERM-5` | Popup `#site-access-bar` defaults hidden, shows **Enable on `<host>`** for unpermitted unlisted HTTPS tabs, shows **Reload Tab** for already-permitted uninjected tabs, hides on restricted/injected/standalone tabs, guards double-taps, and surfaces denial feedback | Phase 4 | `extension/popup.html`, `extension/popup.css`, `src/extension/popup-controller.js` | `tests/extension-package.test.js`, `tests/popup-controller.test.js` |
| `PERM-6` | Options page exposes accessible **Custom Call Sites** add/list/remove controls with zero `innerHTML`, normalizes entries, prevents double-taps, and keeps **Grant Call Site Access** scoped to the 13 built-in `CALL_SITE_ORIGINS` | Phase 5 | `extension/options.html`, `extension/options.js` | `tests/extension-package.test.js`, `tests/firefox-extension.test.js` |
| `PERM-7` | Store listing, privacy policies, README, INSTALL, PUBLISHING, and docs accurately describe explicit built-in sites + on-demand custom call sites | Phase 6 | `store/STORE_LISTING.md`, `store/PRIVACY_POLICY.md`, `store/privacy-policy.html`, `privacy.html`, `PUBLISHING.md`, `INSTALL.md`, `docs.html`, `README.md` | `tests/cws-package.test.js` |
| `PERM-8` | Rebuilt `extension/lib/`, `dist/{cws,firefox,safari}/`, and `dist/pwa/` match updated sources and pass all packaging checks | Phase 6 | `extension/lib/`, `dist/` | `tests/extension-package.test.js`, `tests/cws-package.test.js` |

---

## TDD Workflow & Harness Rules

1. **Red**: Add failing deterministic `Deno.test` assertions covering both happy paths and sad/edge paths before editing production files.
2. **Green**: Apply the smallest production edit that satisfies the behavior while following existing repo patterns and helpers.
3. **Refactor**: Keep comments minimal and intent-focused; do not add file header comments to any file (and remove any existing header comment if a modified file has one).
4. **Manual Test Execution**: Per Luke's Coding Harness, do **not** run `deno test` / `./test.sh` automatically; list the test files updated so Luke runs them manually.

---

## Ordered Phased TDD Implementation Steps

### Phase 1: Manifest Explicit Allowlist & CWS Wildcard Audit (`PERM-1`)
**Target Source**: `extension/manifest.json`, `scripts/package-cws.js`
**Target Tests**: `tests/extension-package.test.js`, `tests/cws-package.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - In `tests/extension-package.test.js`, assert `manifest.permissions` equals `["storage", "activeTab", "scripting"]`, `manifest.optional_host_permissions` remains `["https://*/*", "http://localhost/*", "http://127.0.0.1/*"]`, and both `MAIN` and `ISOLATED` `content_scripts[].matches` equal the exact 13 explicit built-in call-site patterns.
  - Assert `manifest.content_scripts` still preserves `run_at: "document_start"`, `all_frames: true`, and `["page-bridge.js"]` / `["content-script.js"]`.
- **Sad / regression guards**:
  - In `tests/cws-package.test.js`, test `auditExtensionForCws()` rejects manifests whose `content_scripts[].matches` include `"https://*/*"`, `"http://*/*"`, `"*://*/*"`, or `"<all_urls>"`.

#### Green — Implementation Changes
- Update `extension/manifest.json` `permissions` and `content_scripts[].matches`.
- Extend `auditExtensionForCws()` in `scripts/package-cws.js` to reject broad wildcard patterns in `content_scripts[].matches` with a clear `CWS Audit:` error message.

---

### Phase 2: `webext-api.js` Origin Helpers, Storage, Sync & JSDoc Contract (`PERM-2`, `PERM-3`)
**Target Source**: `src/extension/webext-api.js`
**Target Tests**: `tests/webext-api.test.js`, `tests/src-jsdoc-contract.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Assert `CALL_SITE_ORIGINS` equals the 13 explicit built-in call-site patterns.
  - Test `normalizeCallSiteOriginPattern()` strips paths/queries/hashes (e.g., `https://calls.example.com/room/123?foo=bar` → `{ ok: true, originPattern: "https://calls.example.com/*", hostLabel: "calls.example.com" }`) and allows `http://localhost:3000/call` and `http://127.0.0.1:8080`.
  - Test `isBuiltInCallSiteOrigin()` matches exact origins (`https://meet.google.com/*`) and wildcard subdomains (`https://us02web.zoom.us/*`, `https://ptb.discord.com/*`) while returning `false` for unlisted hosts.
  - Test `sanitizeCustomCallSites()` normalizes, deduplicates, excludes built-in origins, and caps at 50 entries.
  - Test `queryActiveTabStatus()` preserves `tabUrl` and `tabId` on both `"ok"` and `"not-injected"` results.
  - Test `loadCustomCallSites()` / `saveCustomCallSites()` read and write `CUSTOM_CALL_SITES_STORAGE_KEY` strictly in `storage.local` (never `storage.sync`).
  - Test `syncCustomCallSiteContentScripts()` registers `CUSTOM_MAIN_SCRIPT_ID` and `CUSTOM_ISOLATED_SCRIPT_ID` with `runAt: "document_start"`, `allFrames: true`, and `persistAcrossSessions: true` when valid granted custom origins exist, and unregisters both IDs when zero remain.
  - Test `enableCustomCallSite()` invokes `permissions.request({ origins: [originPattern] })` **synchronously** before any `await`, saves non-built-in origins to `storage.local`, calls `syncCustomCallSiteContentScripts()`, and returns `isBuiltIn: true` without adding built-in origins to custom storage.
  - Test `removeCustomCallSite()` removes the origin from storage, re-syncs dynamic scripts, and calls `permissions.remove()` when the origin does not match the configured LLM endpoint.
  - Register all new constants, typedefs, and exported functions in `tests/src-jsdoc-contract.test.js`.
- **Sad / edge paths**:
  - `normalizeCallSiteOriginPattern()` rejects empty/malformed strings, plain `http://example.com`, restricted schemes (`chrome://`, `chrome-extension://`, `moz-extension://`, `edge://`, `about:`, `file://`, `data:`), and store domains (`chromewebstore.google.com`, `chrome.google.com/webstore`, `addons.mozilla.org`).
  - `syncCustomCallSiteContentScripts()` prunes custom origins whose permission was revoked via `permissions.contains` and still registers `CUSTOM_ISOLATED_SCRIPT_ID` when registering `CUSTOM_MAIN_SCRIPT_ID` with `world: "MAIN"` throws (Safari 16.4 fallback).
  - `enableCustomCallSite()` returns `{ ok: false, granted: false, ... }` cleanly on denied (`false`) or rejected `permissions.request`, and handles standalone environments (`!api?.permissions`) without throwing.
  - `removeCustomCallSite()` skips `permissions.remove()` when the removed call site matches the active LLM endpoint origin returned by `loadLlmConfig(root)`.

#### Green — Implementation Changes
- Update `CALL_SITE_ORIGINS` and `queryActiveTabStatus()` in `src/extension/webext-api.js`.
- Add `CUSTOM_CALL_SITES_STORAGE_KEY`, `CUSTOM_MAIN_SCRIPT_ID`, `CUSTOM_ISOLATED_SCRIPT_ID`, and the JSDoc-typed helpers described in the specification plan.

---

### Phase 3: Background Service Worker Lifecycle Sync (`PERM-4`)
**Target Source**: `extension/background.js`
**Target Tests**: `tests/firefox-extension.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Verify `background.js` triggers `syncCustomCallSiteContentScripts()` on `runtime.onInstalled`, `runtime.onStartup`, `permissions.onRemoved`, and runtime message `{ type: "SYNC_CUSTOM_CALL_SITES" }` (returning `{ ok: true, ... }`).
- **Sad / edge paths**:
  - Verify missing `permissions.onRemoved` or `scripting` APIs do not throw during worker startup.
  - Verify a rejected sync during `SYNC_CUSTOM_CALL_SITES` returns `{ ok: false, code: "INTERNAL", error: ... }` instead of leaving the message channel hanging.

#### Green — Implementation Changes
- Import and invoke `syncCustomCallSiteContentScripts` in `extension/background.js` for `onInstalled`, `onStartup`, `permissions.onRemoved`, and `SYNC_CUSTOM_CALL_SITES`.

---

### Phase 4: Popup "Enable on `<host>`" & "Reload Tab" Flow (`PERM-5`)
**Target Source**: `extension/popup.html`, `extension/popup.css`, `src/extension/popup-controller.js`
**Target Tests**: `tests/extension-package.test.js`, `tests/popup-controller.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - In `tests/extension-package.test.js`, assert `#site-access-bar` defaults to `hidden` in `extension/popup.html` with `#site-access-btn` inside it, and `.site-access-bar[hidden] { display: none; }` appears after `.site-access-bar` in `extension/popup.css`.
  - In `tests/popup-controller.test.js`, test:
    - When `queryActiveTabStatus()` returns `reason: "not-injected"` for an unpermitted HTTPS URL (`https://calls.example.com/room`), `#site-access-bar` is visible, `#site-access-btn.textContent` is `"Enable on calls.example.com"`, and `#popup-status` reports site access is not enabled.
    - Clicking `#site-access-btn` invokes `permissions.request` synchronously; on grant, button switches to `"Reload Tab"` and status prompts to reload.
    - Clicking `#site-access-btn` in `"reload"` mode calls `tabs.reload(tabId)` and updates status to `"Reloading calls.example.com..."`.
    - When `queryActiveTabStatus()` returns `reason: "not-injected"` for an already-permitted origin (built-in or previously enabled), `#site-access-btn` starts directly in `"reload"` mode (`"Reload Tab"`).
    - When `queryActiveTabStatus()` returns `injected: true`, `#site-access-bar.hidden === true`.
- **Sad / edge paths**:
  - Restricted URL (`chrome://extensions`, `https://chromewebstore.google.com/...`) or standalone preview keeps `#site-access-bar.hidden === true`.
  - Denied permission prompt keeps mode `"enable"`, displays clear feedback, and re-enables `#site-access-btn` for retry.
  - Rapid double-click while `permissions.request` is pending triggers only a single request.

#### Green — Implementation Changes
- Add `#site-access-bar` / `#site-access-btn` in `extension/popup.html` and styles in `extension/popup.css`.
- Update `refreshTabStatus()` and wire `#site-access-btn` with an in-flight guard (`siteAccessBusy`) in `src/extension/popup-controller.js`.

---

### Phase 5: Options Page Custom Call Sites Management (`PERM-6`)
**Target Source**: `extension/options.html`, `extension/options.js`
**Target Tests**: `tests/extension-package.test.js`, `tests/firefox-extension.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - In `tests/extension-package.test.js`, assert `extension/options.html` includes labeled `#custom-site-input`, `#add-custom-site-btn`, `#custom-sites-status` (`role="status"` `aria-live="polite"`), and `#custom-sites-list`, and assert `options.js` contains zero `innerHTML` assignments.
  - In `tests/firefox-extension.test.js`:
    - Update the existing `grant-site-access-btn` assertion to expect the 13 built-in `CALL_SITE_ORIGINS` (instead of `["https://*/*", ...]`).
    - Test adding `https://calls.example.com/meeting/42` calls `permissions.request` synchronously with `["https://calls.example.com/*"]`, renders a list row with a **Remove** button, clears the input, and persists to `storage.local`.
    - Test clicking **Remove** deletes the site from storage, re-syncs dynamic scripts, and removes the row from `#custom-sites-list`.
- **Sad / edge paths**:
  - Invalid/restricted URLs skip `permissions.request` and show an error in `#options-error`.
  - Denied permission prompt leaves `#custom-sites-list` unchanged and shows clear feedback.
  - Adding a built-in site (e.g., `https://meet.google.com`) informs the user it is already supported by default without adding a duplicate entry.
  - Double-clicking `#add-custom-site-btn` while a request is in flight triggers only one request.

#### Green — Implementation Changes
- Add the **Custom Call Sites** markup to `extension/options.html`.
- Implement DOM-safe rendering (`createElement` + `textContent`) and add/remove handlers with in-flight guards in `extension/options.js`.

---

### Phase 6: Docs, Privacy Policies & Bundle Rebuild (`PERM-7`, `PERM-8`)
**Target Files**: `store/STORE_LISTING.md`, `store/PRIVACY_POLICY.md`, `store/privacy-policy.html`, `privacy.html`, `PUBLISHING.md`, `INSTALL.md`, `docs.html`, `README.md`, `extension/lib/`, `dist/{cws,firefox,safari}/`, `dist/pwa/`
**Target Tests**: `tests/cws-package.test.js`, `tests/extension-package.test.js`

#### Steps
- Update `store/STORE_LISTING.md` Permission Justifications (`storage`, `activeTab`, `scripting`, `optional_host_permissions`, explicit `content_scripts` sites) and Reviewer Verification Instructions.
- Update `store/PRIVACY_POLICY.md`, `store/privacy-policy.html`, `privacy.html`, `PUBLISHING.md`, `INSTALL.md`, `docs.html`, and `README.md` so all docs match the narrowed static allowlist and on-demand custom call-site model.
- Add/update assertions in `tests/cws-package.test.js` checking that `store/STORE_LISTING.md` and `store/PRIVACY_POLICY.md` document `activeTab`, `scripting`, and explicit call-site matching.
- Rebuild extension outputs (`./build-extension.sh` or `./build-extension.sh --no-xcode`) and PWA output (`./build-pwa.sh`).

---

## Files & Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `extension/manifest.json` | Edit | Add `activeTab`/`scripting`; narrow `content_scripts[].matches` to 13 explicit patterns |
| `scripts/package-cws.js` | Edit | Reject broad static wildcards in `auditExtensionForCws()` |
| `src/extension/webext-api.js` | Edit | Narrow `CALL_SITE_ORIGINS`, preserve `tabUrl`/`tabId`, add custom call-site helpers |
| `extension/lib/extension/webext-api.js` | Rebuild | Synced copy of `src/extension/webext-api.js` |
| `extension/background.js` | Edit | Lifecycle sync for dynamic custom call-site content scripts |
| `extension/popup.html` | Edit | Add `#site-access-bar` and `#site-access-btn` |
| `extension/popup.css` | Edit | Add `.site-access-bar` and `.site-access-bar[hidden]` |
| `src/extension/popup-controller.js` | Edit | Implement popup enable/reload flow with double-tap guard |
| `extension/lib/extension/popup-controller.js` | Rebuild | Synced copy of `src/extension/popup-controller.js` |
| `extension/options.html` | Edit | Add **Custom Call Sites** controls |
| `extension/options.js` | Edit | Implement DOM-safe add/list/remove handlers |
| `store/STORE_LISTING.md`, `store/PRIVACY_POLICY.md`, `store/privacy-policy.html`, `privacy.html`, `PUBLISHING.md`, `INSTALL.md`, `docs.html`, `README.md` | Edit | Align documentation and store disclosures |
| `dist/{cws,firefox,safari}/`, `dist/pwa/` | Rebuild | Refresh packaged release outputs |
| `tests/extension-package.test.js`, `tests/cws-package.test.js`, `tests/firefox-extension.test.js`, `tests/webext-api.test.js`, `tests/popup-controller.test.js`, `tests/src-jsdoc-contract.test.js` | Edit | Full happy-path and sad-path TDD coverage |

---

## Verification

### Automated Checks (run manually by Luke)

```bash
deno fmt --check
deno lint
deno check src/*.js src/shaders/*.js src/llm/*.js src/extension/*.js scripts/*.js
./test.sh --check
```

### Manual Browser Checks

1. Install rebuilt unpacked extension in Chrome and verify no broad *"Read and change all your data on all websites"* install-time warning appears.
2. Confirm automatic injection on a built-in call site (e.g., Google Meet or `webrtc.github.io`).
3. Confirm **Enable on `<host>`** → grant → **Reload Tab** works and persists across reloads/restarts on an unlisted HTTPS site.
4. Confirm `#site-access-bar` stays hidden on restricted pages (`chrome://`, Chrome Web Store).
5. Confirm adding, normalizing, deduplicating, and removing custom call sites in `options.html` works cleanly without revoking a shared LLM endpoint permission.
6. Smoke-test Firefox (**Grant Call Site Access** requests only the 13 built-in patterns) and Safari if shipping cross-browser builds.
