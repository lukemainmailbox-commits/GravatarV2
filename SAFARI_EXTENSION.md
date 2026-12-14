# Safari Web Extension Guide — Shader Avatar (Voice Orb & Singularity)

## 1. Cross-Browser Architecture

A single zero-dependency ES module core in `src/` powers all three distribution targets—the standalone 5-shader web showcase (`index.html`), the Chrome Web Store extension (`extension/` -> `dist/cws/`), and the Safari Web Extension + macOS/iOS Xcode app container (`dist/safari/web-extension/` -> `safari/Shader Avatar/`):

```mermaid
flowchart LR
  subgraph Core["Shared WebGL2 & Web Audio Core (src/)"]
    SH["shaders/avatar-shaders.js\n(Voice Orb, Singularity, Composite)"]
    ENG["avatar-engine.js\n(WebGL2 + captureStream + Keep-Alive)"]
    AUD["avatar-audio-pipeline.js\n(AnalyserNode + passthrough/studio/mute)"]
    BRG["avatar-media-bridge.js\n(mediaDevices Virtual Camera & Mic)"]
    API["extension/webext-api.js\n(browser.* / chrome.* + Storage Fallback)"]
  end

  subgraph Targets["Distribution Targets"]
    WEB["Standalone Web App\n(index.html)"]
    CWS["Chrome Web Store (MV3)\n(extension/ -> dist/cws/)"]
    SAF["Safari Web Extension (MV3)\n(dist/safari/web-extension/)"]
    XC["macOS & iOS Xcode App\n(safari/Shader Avatar/)"]
  end

  SH --> WEB
  SH --> ENG
  ENG --> BRG
  AUD --> BRG
  BRG --> CWS
  BRG --> SAF
  API --> CWS
  API --> SAF
  SAF -->|"xcrun safari-web-extension-converter"| XC
```

---

## 2. Safari & WebKit Compatibility Refactors

Safari supports Manifest V3 Web Extensions (`safari-web-extension-converter`), but introduces several WebKit and Safari-specific runtime differences compared to Chromium. The following refactors ensure seamless behavior across Safari 16.4+, Safari 18+, and Chromium:

### 2.1 Unified `browser.*` / `chrome.*` Adapter & Storage Fallback (`src/extension/webext-api.js`)
- Safari exposes WebExtension APIs under the promise-based `browser.*` namespace (with `chrome.*` aliases), whereas Chromium uses `chrome.*`. `getWebExtApi()` resolves `globalThis.browser ?? globalThis.chrome ?? null`.
- In Safari, `browser.storage.sync` can reject when iCloud Drive / Safari Sync is disabled or in private browsing contexts. `loadStoredAvatarSettings()` and `saveStoredAvatarSettings()` try `storage.sync`, automatically catch & fall back to `storage.local`, and mirror/fallback to `localStorage` for standalone previews.
- Toolbar badge updates (`updateExtensionBadge`) and options page opening (`openExtensionOptions`) guard Safari API variations cleanly.

### 2.2 Dual-Path `MAIN`-World Injection (Safari 18+ & Safari 16.4–17.x)
- Safari 18+ supports `"world": "MAIN"` in `manifest.json` `content_scripts`. Older Safari releases (16.4–17.x) ignore `"world": "MAIN"` or only run content scripts in the isolated world.
- On startup, `extension/content-script.js` sends a `BRIDGE_PING` message over `window.postMessage` (`source: "shader-avatar-extension"`).
- If `page-bridge.js` is already running in `MAIN` world, `src/extension/page-bridge-entry.js` replies immediately with `BRIDGE_PONG`.
- If no `BRIDGE_PONG` arrives within `60ms`, `content-script.js` falls back to injecting `<script src="${ext.runtime.getURL('page-bridge.js')}">` into `(document.head || document.documentElement)` (enabled via `web_accessible_resources` in the Safari manifest) and cleans up the tag after load.

### 2.3 WebKit Media, `<canvas>.captureStream()`, & `AudioContext` Hardening
- **DOM-Mounted Hidden Host Container**: WebKit can throttle or drop frames from detached offscreen `<canvas>` (`captureStream()`) and detached `<video>` elements that are never inserted into the DOM. `src/avatar-media-bridge.js` mounts offscreen avatar `<canvas>` and hidden camera `<video>` elements inside a shared `1px × 1px`, `opacity: 0.001`, `pointer-events: none`, `position: fixed; left: -9999px; top: -9999px`, `aria-hidden="true"` host container when a real `Document` is present, and removes them cleanly on `dispose()`.
- **Inline Video Attributes**: Both `src/avatar-media-bridge.js` and `src/camera-capture.js` set HTML attributes `playsinline` and `muted` (in addition to JS properties) so WebKit permits autoplay without fullscreen hijacking.
- **Resilient `AudioContext.resume()`**: Safari frequently suspends newly created `AudioContext` instances across async `getUserMedia` permission prompts. `src/avatar-audio-pipeline.js` checks `audioCtx.state === "suspended"` in `ensureContextRunning()` during `setMode()` and `readSamples()` and resumes cleanly.

### 2.4 Safari-Tailored `manifest.json` (`scripts/build-safari.js`)
`createSafariManifest()` transforms the CWS-compliant `extension/manifest.json` into `dist/safari/web-extension/manifest.json`:
- Strips Chrome-specific keys rejected/warned on by Safari (`minimum_chrome_version`, `version_name`).
- Adds Retina macOS/iOS app & extension icons (`256×256` and `512×512` PNGs).
- Adds `web_accessible_resources` for `page-bridge.js` on `https://*/*` to support the Safari 16.4–17.x injection fallback.
- Adds `"browser_specific_settings": { "safari": { "strict_min_version": "16.4" } }`.

---

## 3. Build, Xcode Conversion & Testing Guide

### Build Safari Web Extension & Xcode Project
Requires [Deno](https://deno.com/) and Xcode (`xcrun safari-web-extension-converter`):

```bash
deno run --allow-read --allow-write --allow-run scripts/build-safari.js
```

This command:
1. Rebuilds `extension/` via `scripts/build-extension.js`.
2. Generates `dist/safari/web-extension/` (including `icon-256.png`, `icon-512.png`, and Safari `manifest.json`) plus `dist/safari/release-manifest.json` with SHA-256 checksums.
3. Runs `xcrun safari-web-extension-converter` to generate the Swift macOS + iOS container app and Safari Web Extension project in `safari/Shader Avatar/`.

Pass `--no-xcode` to build only `dist/safari/web-extension/` without invoking Xcode.

### Compile-Verify with `xcodebuild` (Unsigned Debug Build)
```bash
xcodebuild -project "safari/Shader Avatar/Shader Avatar.xcodeproj" \
  -scheme "Shader Avatar (macOS)" \
  -configuration Debug \
  -derivedDataPath /tmp/shader-avatar-xcode-derived \
  CODE_SIGNING_ALLOWED=NO \
  build
```

### Test Locally in Safari (macOS)
1. Build and run the **Shader Avatar (macOS)** scheme from Xcode (`safari/Shader Avatar/Shader Avatar.xcodeproj`), or launch the built `.app`.
2. In Safari, enable **Safari -> Settings -> Advanced -> Show features for web developers**.
3. Enable **Safari -> Settings -> Developer -> Allow Unsigned Extensions** (note: Safari resets this toggle on quit for unsigned local builds).
4. Open **Safari -> Settings -> Extensions** and enable **Shader Avatar**, granting access on **All Websites** (`https://*/*`) or your preferred video call domain.
5. Join an HTTPS WebRTC call (e.g., Google Meet, Jitsi, or `https://webrtc.github.io/samples/src/content/getusermedia/gum/`) and click the **Shader Avatar** toolbar button to switch between **Voice Orb** and **Singularity**.

### App Store Distribution Notes
- Publishing to the Mac App Store / iOS App Store requires signing both the host app and Safari Web Extension targets in Xcode with an Apple Developer Team certificate, enabling App Sandbox + Camera/Microphone usage descriptions if requested, and notarizing/archiving via Xcode Organizer.
- On machines where the daily user is a standard non-admin account, unsigned local testing works in user space, while system-wide `/Applications` installs or developer tooling approvals that require admin rights should be run via `su localadmin`.
