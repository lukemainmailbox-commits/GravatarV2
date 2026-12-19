# Installation Guide

Use this project in two ways:

- **Standalone Web App** — run all 5 interactive WebGL2 audio-reactive shaders (`index.html`) locally in any modern browser.
- **Shader Avatar Browser Extension** — inject **Voice Orb** or **Singularity** directly into browser video calls (Google Meet, Zoom Web, Microsoft Teams Web, Discord Web, Slack Huddles, Jitsi Meet, and standard WebRTC apps).

**Jump to:** [Prerequisites](#prerequisites) · [1. Run Locally in Your Browser](#1-run-locally-in-your-browser-standalone-web-app) · [2. Install as a Test Extension](#2-install-as-a-test-extension-in-your-browser) · [3. Install as a Production Extension](#3-install-as-a-production-extension) · [Troubleshooting](#troubleshooting)

---

## Prerequisites

- **WebGL2-capable browser**: Chrome (`111+`), Microsoft Edge, Brave, Arc, Firefox (`140+`), or Safari (`16.4+` / `18+`).
- **Local HTTP server** *(for running the standalone web app)*: Python 3 (`python3` on macOS/Linux, `py` on Windows) or Node.js (`npx`).
- **[Deno](https://deno.com/)** *(optional for running the web app or loading the pre-built `extension/` folder)*: required only to rebuild extension bundles from `src/`, package Chrome Web Store / Safari releases, or run tests.
- **Xcode** *(macOS only)*: required only to build or sign the Safari Web Extension container app.

---

## 1. Run Locally in Your Browser (Standalone Web App)

Because the app uses native ES modules (`<script type="module">`), opening `index.html` directly over `file://` is blocked by browser CORS rules. Serving the repository over `http://localhost` (or `http://127.0.0.1`) also gives the browser the **secure context** required for microphone, tab audio, and webcam permissions.

### Step 1 — Start a local static server

From the repository root directory, run one of the following commands:

```bash
# macOS / Linux (Python 3)
python3 -m http.server 8123

# Windows (Python 3)
py -m http.server 8123

# Alternative (Node.js)
npx --yes serve -l 8123
```

### Step 2 — Open the app

Open either URL in your browser:

- `http://localhost:8123/`
- `http://127.0.0.1:8123/`

You can jump straight to any shader with its URL hash (`#mandelbulb`, `#techno`, `#horizon`, `#singularity`, or `#voice`), for example:

- `http://localhost:8123/#voice`

### Step 3 — Enable optional Audio & Camera

Audio and camera inputs start **off** by default:

1. In the **Audio Input Bar**, click **Mic / Input** (microphone or loopback device) or **Device / Tab** (browser tab/system audio).
2. In the **Camera Layer Bar**, click **Camera** to composite your webcam behind the active shader (toggle **Blur Camera** for privacy blur).
3. Approve the browser permission prompt when asked.

### Step 4 — Stop the server

Press `Ctrl + C` in the terminal running the HTTP server.

---

## 2. Install as a Test Extension in Your Browser

Install the **Shader Avatar — Voice Orb & Singularity** Manifest V3 extension locally for development and testing.

### Chrome, Edge, Brave, and Arc (Load Unpacked)

1. *(Optional — only needed after modifying files in `src/`)* Rebuild the extension bundle from the repository root:

   ```bash
   deno run --allow-read --allow-write scripts/build-extension.js
   ```

   > A pre-built `extension/` directory is already included in the repository if you are loading straight from a fresh clone.

2. Open your browser's extensions page:
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
   - Brave: `brave://extensions`
   - Arc: `arc://extensions`
3. Turn on **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the `extension/` folder inside the repository root.
5. Pin **Shader Avatar** to your browser toolbar, open (or **reload**) an HTTPS video call tab—such as Google Meet, Zoom Web, Microsoft Teams Web, Discord Web, Slack Huddles, Jitsi Meet, or the WebRTC test page (`https://webrtc.github.io/samples/src/content/getusermedia/gum/`)—and click the **Shader Avatar** toolbar icon to pick **Voice Orb** or **Singularity**.
6. Choose your call mode in the popup:
   - **Replace Default Camera** *(default)*: automatically feeds your active GLSL avatar into the call's default camera.
   - **Virtual Device Only**: exposes **Shader Avatar Camera (Voice Orb / Singularity)** and **Shader Avatar Mic** in the call app's camera/mic picker.

**Reloading after local edits:** Run `deno run --allow-read --allow-write scripts/build-extension.js`, click the **Reload** icon on the **Shader Avatar** card in `chrome://extensions`, and refresh any open call tab so `page-bridge.js` re-injects at `document_start`.

### Firefox (`140+`, Temporary Add-on via `about:debugging`)

1. Build the Firefox MV3 extension bundle and `.xpi` archive from the repository root:

   ```bash
   deno run --allow-read --allow-write scripts/build-firefox.js
   ```

2. Open `about:debugging#/runtime/this-firefox` in Firefox.
3. Click **Load Temporary Add-on…** and select `dist/firefox/web-extension/manifest.json`.
4. Grant site access under `about:addons` → **Shader Avatar** → **Permissions**, or click **Setup & Privacy → Grant Call Site Access** in the extension options tab.
5. Open or reload an HTTPS video call tab (or `https://webrtc.github.io/samples/src/content/getusermedia/gum/`) and click the **Shader Avatar** toolbar icon.

See [FIREFOX_EXTENSION.md](./FIREFOX_EXTENSION.md) for Gecko MV3 manifest differences, compatibility fixes, and AMO submission notes.

### Safari on macOS (Unsigned Local Test Build)

1. Generate the Safari Web Extension bundle and Xcode project from the repository root:

   ```bash
   deno run --allow-read --allow-write --allow-run scripts/build-safari.js
   ```

   *(Pass `--no-xcode` if you only want to regenerate `dist/safari/web-extension/` without running `xcrun safari-web-extension-converter`.)*

2. Build and launch the container app:
   - **Via Xcode**: open `safari/Shader Avatar/Shader Avatar.xcodeproj` and run the **Shader Avatar (macOS)** scheme.
   - **Via CLI (unsigned debug build)**:

     ```bash
     xcodebuild -project "safari/Shader Avatar/Shader Avatar.xcodeproj" \
       -scheme "Shader Avatar (macOS)" \
       -configuration Debug \
       -derivedDataPath /tmp/shader-avatar-xcode-derived \
       CODE_SIGNING_ALLOWED=NO \
       build
     ```

     Then open the built `Shader Avatar.app` from `/tmp/shader-avatar-xcode-derived/Build/Products/Debug/`.

3. In Safari, open **Safari → Settings → Advanced** and enable **Show features for web developers**.
4. Open **Safari → Settings → Developer** and enable **Allow Unsigned Extensions** *(Safari resets this toggle whenever you quit Safari)*.
5. Open **Safari → Settings → Extensions**, check **Shader Avatar**, and allow access on **All Websites** (`https://*/*`) or your specific video call domains.
6. Open or reload an HTTPS WebRTC call page and click the **Shader Avatar** toolbar button.

See [SAFARI_EXTENSION.md](./SAFARI_EXTENSION.md) for WebKit compatibility and Xcode conversion details.

---

## 3. Install as a Production Extension

### For End Users (Official Store Install — Recommended)

- **Chrome, Edge, Brave, and Arc (Chrome Web Store)**:
  1. Open the published **Shader Avatar — Voice Orb & Singularity** listing on the Chrome Web Store.
  2. Click **Add to Chrome** (or **Get** in Edge).
  3. Confirm the requested permissions (`storage` and HTTPS video-call site access).
  4. Pin the **Shader Avatar** icon to your toolbar and reload any open video call tab.
  - Store installs receive automatic background updates with no Developer mode prompts.
- **Firefox (addons.mozilla.org / Signed `.xpi`)**:
  1. Install **Shader Avatar** from addons.mozilla.org (or open a signed `.xpi` package directly in Firefox).
  2. Approve the requested permissions (`storage` and video-call site access).
  3. Pin the **Shader Avatar** icon to your toolbar and reload any open video call tab.
- **Safari (Mac App Store / iOS App Store)**:
  1. Install **Shader Avatar** from the App Store.
  2. Launch the **Shader Avatar** app once so macOS/iOS registers the Safari extension.
  3. Enable **Shader Avatar** under **Safari → Settings → Extensions** (macOS) or **Settings → Safari → Extensions** (iOS) and grant access on your video call websites.

### For Maintainers (Building & Publishing Production Releases from Source)

#### Chrome Web Store Production Package

1. Run the audited CWS release packager from the repository root:

   ```bash
   deno run --allow-read --allow-write scripts/package-cws.js
   ```

   This rebuilds `extension/`, generates store graphics in `store/assets/`, audits `manifest.json` and all scripts against Manifest V3 policies, and writes:
   - `dist/cws/shader-avatar-cws-v1.0.0.zip` — upload-ready archive with `manifest.json` at root.
   - `dist/cws/release-manifest.json` — SHA-256 checksums for the archive, files, and store graphics.

2. Host `store/privacy-policy.html` at a public HTTPS URL (for example, GitHub Pages).
3. In the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole), upload `dist/cws/shader-avatar-cws-v1.0.0.zip` and the graphics from `store/assets/`, then copy the listing copy, permission justifications, and reviewer steps from [store/STORE_LISTING.md](./store/STORE_LISTING.md).
4. Publish as **Public**, **Unlisted** (installable via direct link), or **Private / Trusted Testers**, then install directly from the resulting store URL.

> **Note:** Consumer builds of Chrome block unsigned local `.crx` installations outside the Chrome Web Store. For managed company devices without store access, administrators can deploy via Chrome Enterprise's `ExtensionInstallForcelist` policy.

#### Firefox Production Package (AMO / Signed `.xpi`)

1. Build and audit the Firefox MV3 `.xpi` archive from the repository root:

   ```bash
   deno run --allow-read --allow-write scripts/build-firefox.js
   ```

   This writes `dist/firefox/web-extension/`, `dist/firefox/shader-avatar-firefox-v1.0.0.xpi`, and SHA-256 metadata in `dist/firefox/release-manifest.json`.
2. *(Optional)* Run `npx --yes web-ext lint -s dist/firefox/web-extension` to double-check against Mozilla's linter.
3. Upload `dist/firefox/shader-avatar-firefox-v1.0.0.xpi` to [addons.mozilla.org](https://addons.mozilla.org/developers/) (Listed or Unlisted signing). Confirm the permanent `browser_specific_settings.gecko.id` before your first submission.

#### Safari Production Release (Signed & Notarized / App Store)

1. Build the Safari Web Extension and Xcode project:

   ```bash
   deno run --allow-read --allow-write --allow-run scripts/build-safari.js
   ```

2. Open `safari/Shader Avatar/Shader Avatar.xcodeproj` in Xcode and select your **Apple Developer Team** for signing on both the host app and Safari Web Extension targets.
3. Choose **Product → Archive** and use **Xcode Organizer** to either:
   - Submit to the **Mac App Store / iOS App Store**, or
   - Export a **Developer ID–signed and notarized** `Shader Avatar.app` for direct macOS distribution (signed builds run in Safari without enabling *Allow Unsigned Extensions*).

> **macOS Permissions Note:** On a Mac where your daily account is a standard (non-admin) user, testing locally in user space works with no elevated rights, while installing an exported `.app` system-wide into `/Applications` requires authenticating as an administrator (for example via `su localadmin`).

---

## Troubleshooting

- **`file://` CORS error when opening `index.html`**: Start the local HTTP server (`python3 -m http.server 8123`) and visit `http://localhost:8123/` instead of opening the HTML file directly.
- **Microphone or camera permission blocked**: Confirm the page URL starts with `http://localhost`, `http://127.0.0.1`, or `https://` (browsers block `getUserMedia` on plain `http://` LAN IP addresses).
- **Extension does not appear in a call's camera list**: Reload the call tab after enabling or reloading the extension so `page-bridge.js` wraps `navigator.mediaDevices` at `document_start`.
- **Firefox temporary add-on loses site access after loading**: Enable access under `about:addons` → **Shader Avatar** → **Permissions**, or click **Setup & Privacy → Grant Call Site Access**, then reload the call tab.
- **Firefox `permissions.request` error on custom LLM setup**: Use the rebuilt `dist/firefox/web-extension/` bundle (which invokes `permissions.request()` synchronously inside click handlers) rather than an outdated build.
- **Unsigned Safari extension turns off after restarting Safari**: Re-enable **Safari → Settings → Developer → Allow Unsigned Extensions** (only required for unsigned test builds, not signed production builds).
- **WebGL2 initialization error**: Make sure hardware acceleration is enabled in your browser settings.

---

## Related Documentation

- [README.md](./README.md) — Project overview, shaders, controls, accessibility, and tests
- [AVATAR_EXTENSION.md](./AVATAR_EXTENSION.md) — Extension architecture and engineering details
- [FIREFOX_EXTENSION.md](./FIREFOX_EXTENSION.md) — Firefox `140+` MV3 compatibility, `.xpi` build, and AMO guide
- [SAFARI_EXTENSION.md](./SAFARI_EXTENSION.md) — Safari / WebKit compatibility and Xcode guide
- [store/STORE_LISTING.md](./store/STORE_LISTING.md) — Chrome Web Store submission metadata & reviewer guide
- [store/PRIVACY_POLICY.md](./store/PRIVACY_POLICY.md) — Extension privacy policy
