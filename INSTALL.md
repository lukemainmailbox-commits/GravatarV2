# GravatarV2 / Shader Avatar — Installation & Local Build Guide

This guide covers installing **GravatarV2 / Shader Avatar** directly from the **Chrome Web Store** (recommended for Chrome, Microsoft Edge, Brave, Arc, Opera, and Vivaldi), as well as building and installing locally as an **offline Progressive Web App (PWA)** or sideloaded **Manifest V3 browser extension**.

## Chrome Web Store (Recommended — Live Install)

**GravatarV2 / Shader Avatar** (**GravatarV2: Audio-Reactive Call Avatars**, `v1.0.2`; initial launch **December 25, 2026**) is live on the Chrome Web Store. It supports **Chrome, Microsoft Edge, Brave, Arc, Opera, and Vivaldi (`111+`)** with no local build tools or Developer Mode required.

- **Store listing:** [https://chromewebstore.google.com/detail/gravatar-v2-—-audio-react/bhkblfdaedmephdohehdgcbldjmdihak](https://chromewebstore.google.com/detail/gravatar-v2-—-audio-react/bhkblfdaedmephdohehdgcbldjmdihak)

1. Open the [GravatarV2 / Shader Avatar Chrome Web Store listing](https://chromewebstore.google.com/detail/gravatar-v2-—-audio-react/bhkblfdaedmephdohehdgcbldjmdihak) and click **Add to Chrome** (or your Chromium browser's install button).
2. Confirm installation and pin **GravatarV2 / Shader Avatar** to your browser toolbar.
3. Open or reload a built-in call tab (Google Meet, Zoom Web, Slack, Microsoft Teams, Discord Web, Jitsi Meet, Gather, Webex, Whereby, `webrtc.github.io`, or `localhost`). On any other HTTPS call portal, open the toolbar popup and click **Enable on `<host>`** → **Reload Tab** (or manage sites under **Setup & Privacy → Custom Call Sites**).
4. Click the **GravatarV2 / Shader Avatar** toolbar icon to pick **Voice Orb**, **Singularity**, **Sonic Horizon**, or **Custom AI**, toggle **Pause / Resume** (live-feed freeze), or open **Setup & Privacy** (`options.html`) for first-time mic/camera permissions and optional BYOK/Ollama setup.
5. Updates are delivered automatically by the Chrome Web Store.

*Continue below if you want to install the offline PWA locally, develop from source, or sideload the Firefox or Safari builds.*

## Prerequisites

- **Deno:** Required for all builds. The helper scripts (`./build-pwa.sh`, `./build-extension.sh`, and `./build.sh`) invoke Deno directly with zero npm dependencies.
- **Python 3 or Node.js (`npx`):** Used by `./build-pwa.sh --serve` and `./run.sh` to serve the local PWA over HTTP, and optionally by `--lint` for `web-ext lint`.
- **Xcode (macOS only):** Required only for generating and running the Safari Web Extension wrapper project.

---

## Offline PWA (Local Build & Install)

### Build Only

```bash
./build-pwa.sh        # or: deno run --allow-read --allow-write scripts/build-pwa.js
```

This generates PNG icons in `src/pwa/icons/`, stamps a deterministic SHA-256 `CACHE_VERSION` into `dist/pwa/sw.js` (leaving the tracked `src/pwa/sw.js` template clean), audits `src/pwa/manifest.webmanifest`, `src/pwa/index.html`, `src/pwa/docs.html`, `src/pwa/privacy.html`, `src/pwa/styles/site.css`, and precached module coverage, and emits the self-contained static offline bundle into `dist/pwa/`.

### Build & Install Locally (Works After Stopping the Server)

> **Why opening `src/pwa/index.html` via `file://` will not work:** Native ES modules are blocked over `file://` by browser CORS rules, and browsers disable Service Workers, microphone, and camera permissions outside `http://localhost`, `http://127.0.0.1`, or `https://`. Using `./run.sh` (or `./build-pwa.sh --serve`) builds and serves the freshly audited `dist/pwa/` bundle on `http://localhost:8123`. If you previously installed the app from a different port, uninstall it from your browser's apps manager first.

1. Build fresh offline assets and serve `dist/pwa/` strictly on `http://localhost:8123`:
   ```bash
   ./run.sh                  # or: ./build-pwa.sh --serve (--pwa flag still accepted)
   ```
2. Open `http://localhost:8123` in a Chromium browser (Chrome, Edge, Brave, or Arc).
3. Wait until the status pill in the header displays **Offline ready** (meaning `sw.js` has finished precaching the app shell).
4. Click **Install App** in the header (or the install icon in the address bar / browser menu → *Install Shader Avatar*).
5. Stop the local server with `Ctrl+C`.
6. Launch the installed app—the landing page, live 4-shader WebGL2 sandbox (plus local **Mic / Input** and **Camera**), [`src/pwa/docs.html`](./src/pwa/docs.html), and [`src/pwa/privacy.html`](./src/pwa/privacy.html) open and work fully offline from the cache-first Service Worker.

### Updating a Locally Installed PWA

1. Run `./run.sh` (or `./build-pwa.sh --serve`).
2. Reopen the installed app.
3. When the **Reload to update** button appears, click **Reload to update**.
4. Wait until **Offline ready** reappears, then stop the server with `Ctrl+C`.

### Caveats

- **Keep site data for `http://localhost:8123`:** Clearing cookies/site data for that origin deletes the precached app shell; re-run `./build-pwa.sh --serve` to re-cache it.
- **Mobile/iOS, macOS Safari & multi-device installs:** Local `http://localhost:8123` installs apply only to that machine and browser profile. For macOS Safari (**File → Add to Dock…**), iOS/iPadOS (**Share → Add to Home Screen**), or multi-device access, host `dist/pwa/` over HTTPS (for example via GitHub Pages below).
- **Secure context for audio/camera & Service Workers:** Plain `http://` LAN IP addresses block Service Workers and `getUserMedia`; always use `http://localhost`, `http://127.0.0.1`, or `https://`.

### Deploying & Installing via GitHub Pages (HTTPS)

The repository includes [`.github/workflows/deploy-pages.yml`](./.github/workflows/deploy-pages.yml), which builds, audits (including `.nojekyll`, `release-manifest.json`, and subpath-safe URL checks), runs the PWA/shared-core test suites, type-checks the PWA modules, and deploys `dist/pwa/` to GitHub Pages with zero manual branch management.

1. **One-time repository setup:** Open **Settings → Pages → Build and deployment** on GitHub and set **Source** to **GitHub Actions**.
2. **Deploy:** Push or merge to `main` (or trigger manually via **Actions → Deploy PWA to GitHub Pages → Run workflow**). Pull requests targeting `main` run the build, audit, and tests only—never deploying or holding Pages write permissions.
3. **Open the live HTTPS app:** Visit `https://lukemainmailbox-commits.github.io/Shader-Avatar-Manager/` (all URLs are strictly `./`-relative, so the same bundle works unchanged on forks and custom domains configured in GitHub Pages settings).
4. **Install over HTTPS:**
   - **Desktop Chromium (Chrome, Edge, Brave, Arc):** Wait for **Offline ready**, then click **Install App** (or the address-bar install icon).
   - **macOS Safari:** Click **File → Add to Dock…**.
   - **iOS / iPadOS Safari:** Tap **Share → Add to Home Screen**.
5. **Updates:** After a new deployment, reopen the app and click **Reload to update** when it appears (`updateViaCache: "none"` bypasses GitHub Pages' 10-minute `sw.js` cache).

To test subpath-hosted behavior locally before pushing:

```bash
./build-pwa.sh --serve --subpath Shader-Avatar-Manager
# Open http://localhost:8123/Shader-Avatar-Manager/
```

---

## Browser Extension (Local Build & Install)

### Build Commands

| Command | Equivalent Deno script | Output |
| :--- | :--- | :--- |
| `./build-extension.sh` (or `all`) | `package-cws.js` + `build-firefox.js` + `build-safari.js` | `extension/`, `dist/{cws,firefox,safari}/`, `safari/Shader Avatar/` |
| `./build-extension.sh chrome` (or `extension`) | `deno run --allow-read --allow-write scripts/build-extension.js` | `extension/` |
| `./build-extension.sh cws` | `deno run --allow-read --allow-write scripts/package-cws.js` | `dist/cws/` |
| `./build-extension.sh firefox` | `deno run --allow-read --allow-write scripts/build-firefox.js` | `dist/firefox/web-extension/` + `.xpi` |
| `./build-extension.sh safari --no-xcode` | `deno run --allow-read --allow-write --allow-run scripts/build-safari.js --no-xcode` | `dist/safari/web-extension/` |
| `./build-extension.sh safari-xcode` (or `safari`) | `deno run --allow-read --allow-write --allow-run scripts/build-safari.js` | `safari/Shader Avatar/` Xcode project |
| `./build-extension.sh safari-app` | `xcodebuild` (unsigned macOS Debug `.app`) | `/tmp/shader-avatar-xcode-derived/Build/Products/Debug/Shader Avatar.app` |

### Chrome / Edge / Brave / Arc

> **Tip:** Most users should install the published build directly from the [Chrome Web Store](#chrome-web-store-recommended--live-install). Use the steps below only when developing from source or testing local changes.

1. Build the Chrome target (the generated `extension/lib/`, `extension/page-bridge.js`, and `extension/icons/` are not committed or version-controlled, so this step is required after every clone and `src/` change):
   ```bash
   ./build-extension.sh chrome
   ```
2. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions` / `arc://extensions`).
3. Enable **Developer mode**.
4. Click **Load unpacked** and select `extension/`.
5. Pin **GravatarV2 / Shader Avatar** to your toolbar, reload any open built-in call tab (Google Meet, Zoom Web, Slack, Microsoft Teams, Discord Web, Jitsi, Gather, Webex, Whereby, `webrtc.github.io`, or localhost), and click the toolbar icon to pick **Voice Orb**, **Singularity**, **Sonic Horizon**, or **Custom AI**. On any other HTTPS call portal, open the popup and click **Enable on `<host>`** → **Reload Tab** (or manage origins in **Setup & Privacy → Custom Call Sites**). Use **Fullscreen** or **Device / Tab** (or **Setup & Privacy → Open Full-Tab Preview**) to open `popup.html?standalone=1` for fullscreen preview and tab/system audio testing. Single-key shortcuts (`1`–`4`, `P`, `F`) can be toggled off from the popup footer.

### Firefox

1. Build the Firefox target:
   ```bash
   ./build-extension.sh firefox
   ```
   This outputs both the unpacked extension (`dist/firefox/web-extension/`) and the `.xpi` package (`dist/firefox/shader-avatar-firefox-v1.0.0.xpi`), with the required `browser_specific_settings.gecko.id` (`shader-avatar@luke-morgan.com`) already configured.

#### Option A: Temporary Debug Load (`about:debugging`)

Works on any Firefox edition without signing, and is automatically removed when Firefox restarts.

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select `dist/firefox/web-extension/manifest.json` (or `dist/firefox/shader-avatar-firefox-v1.0.0.xpi`).

#### Option B: Install from File (`.xpi`) via `about:addons`

For a persistent local debug or self-distributed install, follow Mozilla's [Installing self-distributed extensions](https://extensionworkshop.com/documentation/publish/install-self-distributed/) workflow:

- **Signing requirement:**
  - **Local unsigned debug `.xpi` (Firefox Developer Edition, Nightly, or ESR):** Open `about:config` and set `xpinstall.signatures.required` to `false` so Firefox allows installing the unsigned local `dist/firefox/shader-avatar-firefox-v1.0.0.xpi`. Standard Firefox Release and Beta ignore this preference and require a Mozilla-signed `.xpi`.
  - **Standard Firefox Release / Beta (self-distributed `.xpi`):** Submit `dist/firefox/shader-avatar-firefox-v1.0.0.xpi` to the AMO Developer Hub as an **Unlisted** add-on (or run `web-ext sign --channel=unlisted`) to obtain a signed `.xpi` before installing from file.

1. Open **Add-ons and themes** (`about:addons`) in Firefox.
2. Click the **gear icon** (settings/tools menu) in the upper-right corner and select **Install Add-on From File…**.
3. Browse to and select `dist/firefox/shader-avatar-firefox-v1.0.0.xpi` (or your AMO-signed `.xpi`).
4. Review the permissions prompt and click **Add**.

#### After Installing

1. Grant site access under `about:addons` → **GravatarV2 / Shader Avatar** → **Permissions** (or click **Setup & Privacy → Grant Call Site Access** in the extension options tab).
2. Reload any open HTTPS video call tab and click the **GravatarV2 / Shader Avatar** toolbar icon.

### Safari (macOS)

1. Generate the Xcode wrapper project (requires macOS + Xcode; optionally set `SAFARI_BUNDLE_ID=com.yourcompany.shaderavatar`):
   ```bash
   ./build-extension.sh safari-xcode
   ```
2. Open `safari/Shader Avatar/Shader Avatar.xcodeproj` in Xcode and run the **Shader Avatar (macOS)** scheme.
3. In Safari, open **Settings → Advanced** and enable **Show features for web developers**.
4. Check **Develop → Allow Unsigned Extensions**.
5. Open **Safari → Settings → Extensions**, enable **GravatarV2 / Shader Avatar**, and grant access on your video call websites.
6. Reload any open HTTPS video call tab and click the **GravatarV2 / Shader Avatar** toolbar icon.

### Updating a Local Extension

Rebuild with `./build-extension.sh <target>`, then:
- **Chrome / Edge / Brave / Arc:** Click **Reload** on the **GravatarV2 / Shader Avatar** card in `chrome://extensions`.
- **Firefox:**
  - Temporary add-on: click **Reload** on the temporary add-on in `about:debugging#/runtime/this-firefox`.
  - Installed from file: reinstall the rebuilt (or re-signed) `.xpi` via `about:addons` → gear icon → **Install Add-on From File…**.
- **Safari:** Re-run the **Shader Avatar (macOS)** scheme from Xcode.

Refresh any open video call tab after reloading so `page-bridge.js` re-injects at `document_start`.

For store packaging and Chrome Web Store, Firefox Add-ons (AMO), and Safari App Store submission checklists, see [PUBLISHING.md](./PUBLISHING.md), [PRODUCT_VISION.md](./PRODUCT_VISION.md), [store/STORE_LISTING.md](./store/STORE_LISTING.md), and [store/PRIVACY_POLICY.md](./store/PRIVACY_POLICY.md).
