# Firefox Web Extension Guide — Shader Avatar (Voice Orb, Singularity & Custom)

## 1. Cross-Browser Architecture

A single zero-dependency ES module core in `src/` powers all four distribution targets—the standalone 5-shader web showcase (`index.html`), the Chrome Web Store extension (`extension/` -> `dist/cws/`), the Safari Web Extension + Xcode container (`dist/safari/web-extension/` -> `safari/Shader Avatar/`), and the Firefox MV3 extension + AMO-ready `.xpi` archive (`dist/firefox/web-extension/` -> `dist/firefox/shader-avatar-firefox-v1.0.0.xpi`):

```mermaid
flowchart LR
  subgraph Core["Shared WebGL2 & Web Audio Core (src/)"]
    SH["shaders/avatar-shaders.js\n(Voice Orb, Singularity, Custom)"]
    ENG["avatar-engine.js\n(WebGL2 + captureStream Fallback)"]
    AUD["avatar-audio-pipeline.js\n(AnalyserNode + passthrough/studio/mute)"]
    BRG["avatar-media-bridge.js\n(mediaDevices Virtual Camera & Mic)"]
    API["extension/webext-api.js\n(browser.* / chrome.* + Sync Host Perms)"]
  end

  subgraph Targets["Distribution Targets"]
    WEB["Standalone Web App\n(index.html)"]
    CWS["Chrome Web Store (MV3)\n(extension/ -> dist/cws/)"]
    SAF["Safari Web Extension (MV3)\n(dist/safari/web-extension/)"]
    FF["Firefox 140+ Extension (MV3)\n(dist/firefox/ -> .xpi)"]
  end

  SH --> WEB
  SH --> ENG
  ENG --> BRG
  AUD --> BRG
  BRG --> CWS
  BRG --> SAF
  BRG --> FF
  API --> CWS
  API --> SAF
  API --> FF
```

---

## 2. Firefox MV3 Manifest & Runtime Compatibility

Firefox (`140.0+` / ESR `140`) supports Manifest V3 with `world: "MAIN"` content scripts, `optional_host_permissions`, `storage.session`, ES-module event pages, and `data_collection_permissions`. The following build-time and runtime adaptations keep Firefox fully compatible with zero regressions on Chrome or Safari:

### 2.1 Firefox-Tailored `manifest.json` (`scripts/build-firefox.js`)
`createFirefoxManifest()` transforms the CWS-compliant `extension/manifest.json` into `dist/firefox/web-extension/manifest.json`:
- Strips Chrome-only keys (`minimum_chrome_version`, `version_name`) and omits `web_accessible_resources` (not needed on Firefox `140+`, preventing extension fingerprinting).
- Converts `background` from `service_worker` to a non-persistent ES-module event page: `{ "scripts": ["background.js"], "type": "module" }`.
- Adds `browser_specific_settings.gecko`:
  - `id`: `"shader-avatar@shaderavatar.app"` (required for `browser.storage.sync` and AMO MV3 packages; finalize before the first AMO submission).
  - `strict_min_version`: `"140.0"`.
  - `data_collection_permissions`: `{ "required": ["none"] }` (mandatory for addons.mozilla.org submissions).
- Retains `permissions: ["storage"]`, `optional_host_permissions`, and dual-world `content_scripts` (`world: "MAIN"` and `world: "ISOLATED"` at `run_at: "document_start"`).

### 2.2 Runtime Fixes
- **Synchronous `permissions.request()` user-gesture handling** (`src/extension/webext-api.js`, `extension/options.js`): Firefox rejects `browser.permissions.request()` once any `await` boundary crosses. Click handlers on **Save & Grant Host Access**, **Test Connection**, and **Grant Call Site Access** invoke `permissions.request()` synchronously before awaiting storage writes or checks.
- **Opt-in call-site onboarding** (`extension/options.html`, `extension/options.js`): Adds a **Grant Call Site Access** button requesting `https://*/*`, `http://localhost/*`, and `http://127.0.0.1/*`, and uses browser-neutral `storage.local` / `storage.sync` UI copy.
- **Inline two-step popup reset confirmation** (`src/extension/popup-controller.js`): Native `window.confirm()` dialogs steal focus and dismiss Firefox toolbar popups immediately. In action popups without an injected `confirmFn`, **Reset Defaults** arms `"Confirm Reset?"` for 5 seconds and resets on the second click.
- **AMO-clean DOM clearing** (`src/extension/popup-controller.js`): Replaces `.innerHTML` clearing in `populateDeviceSelect()` with `replaceChildren()` (falling back to `textContent = ""`).
- **`canvas.captureStream(0)` track guard** (`src/avatar-engine.js`): Verifies the zero-FPS video track actually exposes `typeof track.requestFrame === "function"`; if not (or if no video track is returned), stops the zero-FPS track and falls back to `canvas.captureStream(fps)`.
- **Background async rejection safety** (`extension/background.js`): Chains `.catch()` onto every async `runtime.onMessage` branch so unexpected failures always call `sendResponse({ ok: false, code: "INTERNAL", error })` instead of hanging Firefox's promise-based `browser.runtime.sendMessage`.

---

## 3. Build, Audit & Packaging Commands

Requires [Deno](https://deno.com/) (zero external dependencies):

```bash
deno run --allow-read --allow-write scripts/build-firefox.js
```

This command:
1. Rebuilds `extension/` via `scripts/build-extension.js`.
2. Copies production files into `dist/firefox/web-extension/` and writes the Firefox MV3 `manifest.json`.
3. Runs `auditExtensionForFirefox()` to verify Gecko manifest metadata, file references, HTTPS/localhost match patterns, and static security rules (blocking `eval()`, `new Function()`, `document.write()`, `.innerHTML =`, inline `<script>`, and remote scripts/styles).
4. Packages a deterministic ZIP-based `.xpi` archive at `dist/firefox/shader-avatar-firefox-v1.0.0.xpi` with `manifest.json` at root.
5. Writes SHA-256 digests to `dist/firefox/release-manifest.json`.

Optional maintainer linter check (Node.js/npm not required for building):

```bash
npx --yes web-ext lint -s dist/firefox/web-extension
```

---

## 4. Testing Locally in Firefox (`about:debugging`)

1. Run `deno run --allow-read --allow-write scripts/build-firefox.js`.
2. Open `about:debugging#/runtime/this-firefox` in Firefox (`140+`).
3. Click **Load Temporary Add-on…** and select `dist/firefox/web-extension/manifest.json`.
4. Enable call-site access under `about:addons` → **Shader Avatar** → **Permissions**, or click **Setup & Privacy → Grant Call Site Access**.
5. Open or reload an HTTPS WebRTC call page (for example `https://webrtc.github.io/samples/src/content/getusermedia/gum/`, Jitsi Meet, or Google Meet) and click the **Shader Avatar** toolbar icon.

---

## 5. AMO Submission & Signing Notes

- **Permanent Gecko Add-on ID**: Confirm `browser_specific_settings.gecko.id` (currently `shader-avatar@shaderavatar.app`) before the first upload to [addons.mozilla.org (AMO)](https://addons.mozilla.org/developers/). AMO permanently locks an add-on's ID after initial submission.
- **Distribution channel**: Submit `dist/firefox/shader-avatar-firefox-v1.0.0.xpi` as either **Listed** (public AMO listing) or **Unlisted** (self-distributed signed `.xpi`), or sign via `web-ext sign` using AMO API credentials.
- **Data collection declaration**: Verify that `data_collection_permissions: { required: ["none"] }` aligns with AMO's review policy regarding the optional user-configured BYOK LLM endpoint.
- **Privacy policy & source**: Because `extension/page-bridge.js` is bundled from `src/`, provide build reproduction instructions (`deno run --allow-read --allow-write scripts/build-firefox.js`) in AMO reviewer notes if requested.
