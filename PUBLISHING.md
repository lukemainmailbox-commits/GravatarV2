# Publishing Shader Avatar to Extension Marketplaces

**Shader Avatar** builds browser extensions for the **Chrome Web Store**, **Firefox Add-ons (AMO)**, and the **Apple App Store (Safari for macOS & iOS/iPadOS)** — plus **Microsoft Edge Add-ons** as an optional free listing reusing the Chrome Web Store package. Every marketplace below supports publishing the extension to users for free.

---

## Marketplace Summary

| Marketplace | Browsers Covered | Build Command | Release Artifact | Developer Account Fee | Price to Users | Required Public URLs / IDs |
| --- | --- | --- | --- | --- | --- | --- |
| **Chrome Web Store** | Chrome, Brave, Arc, Opera, Vivaldi | `./build-extension.sh cws` | `dist/cws/shader-avatar-cws-v1.0.2.zip` | $5 one-time registration | Free | HTTPS Privacy Policy URL |
| **Firefox Add-ons (AMO)** | Firefox `140.0+` | `./build-extension.sh firefox --lint` | `dist/firefox/shader-avatar-firefox-v1.0.0.xpi` | Free ($0) | Free | Permanent `gecko.id`, HTTPS Privacy Policy URL, source archive |
| **Apple App Store (Safari)** | Safari `16.4+` (macOS & optionally iOS/iPadOS) | `SAFARI_BUNDLE_ID=... ./build-extension.sh safari` | `safari/Shader Avatar/Shader Avatar.xcodeproj` (built from `dist/safari/web-extension/`) | $99/year (Apple Developer Program) | Free ($0.00 tier) | Unique Bundle ID, HTTPS Privacy Policy & Support URLs |
| **Microsoft Edge Add-ons *(Optional)*** | Microsoft Edge | `./build-extension.sh cws` (reuses CWS ZIP) | `dist/cws/shader-avatar-cws-v1.0.2.zip` | Free ($0) | Free | HTTPS Privacy Policy URL |

---

## Shared Pre-Flight Checklist (Do This First)

Complete these checks once before submitting to any store:

1. **Verify quality gates**
   ```bash
   deno test --allow-read
   deno check src/*.js src/pwa/*.js src/shaders/*.js src/llm/*.js src/extension/*.js scripts/*.js
   ```
   Confirm all test suites pass and type checking reports zero errors.

2. **Check manifest version and metadata**
   Inspect [`extension/manifest.json`](./extension/manifest.json) and verify:
   - `version` and `version_name`: currently `1.0.2`
   - `name`: currently `"GravatarV2: Audio-Reactive Call Avatars"` (39 / 45 characters — within Firefox AMO's 45-character limit and shared across Chrome, Firefox, and Safari; `short_name` and `action.default_title`: `"GravatarV2"`)
   - `description`: currently 126 / 132 characters (CWS limit)

3. **Host the Privacy Policy over HTTPS**
   - The standalone public privacy policy page is now built directly into the offline PWA bundle at [`src/pwa/privacy.html`](./src/pwa/privacy.html) (`dist/pwa/privacy.html`), synced with [`store/privacy-policy.html`](./store/privacy-policy.html) and [`store/PRIVACY_POLICY.md`](./store/PRIVACY_POLICY.md). All three files consistently name all four avatar modes (**Voice Orb, Singularity, Sonic Horizon & Custom**) and cover Chrome Web Store Limited Use, Firefox `data_collection_permissions`, Apple App Privacy (`Data Not Collected`), and the public Support URL.
   - **Where to host:** Note that `.github/workflows/deploy-pages.yml.disabled` is currently disabled until explicitly enabled. Once deployed to GitHub Pages (or another static HTTPS host), use `.../privacy.html` as the Privacy Policy URL for Chrome Web Store, Firefox AMO, Apple App Store, and Microsoft Edge Add-ons, and flip each live store URL in [`src/pwa/site-config.js`](./src/pwa/site-config.js).

4. **Build all extension artifacts**
   ```bash
   ./build-extension.sh
   ```
   Or build individual targets (`cws`, `firefox --lint`, `safari`). Verify the generated files and SHA-256 checksums in:
   - [`dist/cws/release-manifest.json`](./dist/cws/release-manifest.json)
   - [`dist/firefox/release-manifest.json`](./dist/firefox/release-manifest.json)
   - [`dist/safari/release-manifest.json`](./dist/safari/release-manifest.json)

5. **Smoke-test each browser build locally**
   Follow [INSTALL.md](./INSTALL.md) to sideload each build and verify it on a standard HTTPS WebRTC test page such as `https://webrtc.github.io/samples/src/content/getusermedia/gum/` (confirm Voice Orb, Singularity, Sonic Horizon, camera blur, Pause/Resume, and Virtual Device Only mode).

---

## 1. Chrome Web Store (Chrome, Brave, Arc, Opera, Vivaldi)

1. **Register a developer account**
   Go to the Chrome Web Store Developer Dashboard, pay the **$5 one-time** registration fee, enable 2-Step Verification on your Google account, and verify your contact email.

2. **Build and audit the release package**
   ```bash
   ./build-extension.sh cws
   ```
   This runs `auditExtensionForCws()`, builds `dist/cws/shader-avatar-cws-v1.0.2.zip`, and generates ready-to-upload graphics in `store/assets/`:
   - `store/assets/store-icon-128x128.png` (`128×128`)
   - `store/assets/screenshot-1-voice-orb-1280x800.png` (`1280×800`)
   - `store/assets/screenshot-2-singularity-1280x800.png` (`1280×800`)
   - `store/assets/promo-small-440x280.png` (`440×280`)
   - `store/assets/promo-marquee-1400x560.png` (`1400×560`)

   *(Optional)* You can also capture and add live `1280×800` screenshots showing **Sonic Horizon** (including Midnight Moon) and the **Custom AI** tab.

3. **Upload the ZIP**
   In the Developer Dashboard, click **Items → New Item** and upload `dist/cws/shader-avatar-cws-v1.0.2.zip`.

4. **Complete the Store Listing tab**
   Copy the item name, short description, category (`Communication`), language (`English`), full description, and image assets from [`store/STORE_LISTING.md`](./store/STORE_LISTING.md).

5. **Complete the Privacy Practices tab**
   Use the prepared copy in [`store/STORE_LISTING.md`](./store/STORE_LISTING.md) to fill out:
   - **Single Purpose Statement**
   - **Permission Justifications** for `storage`, `activeTab`, `scripting`, `optional_host_permissions`, and explicit built-in `content_scripts` sites
   - **Data Usage:** Select **No** (no user data collected; leave all data-type checkboxes unchecked)
   - **Certifications:** Check all three Limited Use compliance boxes
   - **Privacy Policy URL:** Paste the public HTTPS URL where you hosted `store/privacy-policy.html`

6. **Configure Distribution and Testing Instructions**
   - Set visibility to **Public**, pricing to **Free**, and select your target regions (or all regions).
   - Paste the **Reviewer Verification Instructions** from [`store/STORE_LISTING.md`](./store/STORE_LISTING.md) so the review team can test the extension in under 2 minutes with no login or external account.

7. **Submit for review**
   Click **Submit for Review**. The manifest limits static `content_scripts` to 13 explicit built-in call-site patterns (avoiding broad static `https://*/*` warnings) and uses `activeTab` + `scripting` + `optional_host_permissions` for per-origin custom call sites.

---

## 2. Firefox Add-ons (AMO — `addons.mozilla.org`)

1. **Create a Mozilla Add-on Developer account**
   Sign in with a free Mozilla Account at `https://addons.mozilla.org/developers/` and accept the Developer Agreement.

2. **Lock in your permanent Gecko Add-on ID**
   In [`scripts/build-firefox.js`](./scripts/build-firefox.js), `DEFAULT_GECKO_ID` is currently set to:
   ```js
   export const DEFAULT_GECKO_ID = "shader-avatar@luke-morgan.com";
   export const MIN_FIREFOX_VERSION = "140.0";
   ```
   Once published on AMO, the Gecko ID is **permanent** for that listing. If you want to use your own domain email-style ID or UUID, update `DEFAULT_GECKO_ID` in `scripts/build-firefox.js` before your first submission.

3. **Confirm `data_collection_permissions`**
   `scripts/build-firefox.js` writes `data_collection_permissions: { required: ["none"] }`. Built-in shaders make zero network requests, and optional Custom AI sends prompts directly to a user-chosen BYOK/local endpoint (never developer servers). Verify this matches AMO's current declaration policy and explain the opt-in BYOK behavior clearly in **Notes to Reviewers**.

4. **Build, audit, and lint**
   ```bash
   ./build-extension.sh firefox --lint
   ```
   This runs `auditExtensionForFirefox()`, creates `dist/firefox/shader-avatar-firefox-v1.0.0.xpi`, and runs `web-ext lint` via `npx`. Resolve any reported errors before uploading.

5. **Upload to AMO**
   In the Developer Hub, click **Submit a New Add-on**, choose **On this site** (public, free listing), and upload `dist/firefox/shader-avatar-firefox-v1.0.0.xpi`.

6. **Upload source code (required because `page-bridge.js` is bundled)**
   [`scripts/build-extension.js`](./scripts/build-extension.js) bundles 10 modules from `src/` into `extension/page-bridge.js`. When AMO asks whether source code is required to reproduce the build:
   - Select **Yes**.
   - Upload a clean source ZIP containing `src/`, `extension/`, `scripts/`, and `build-extension.sh` (excluding `.git/`, `dist/`, and `safari/`).
   - Provide exact build instructions: the **Deno version** you used and the command:
     ```bash
     deno run --allow-read --allow-write scripts/build-firefox.js
     ```
     which produces `dist/firefox/shader-avatar-firefox-v1.0.0.xpi`.

7. **Complete listing metadata and Notes to Reviewers**
   - Fill out the name, summary, description (adapted from [`store/STORE_LISTING.md`](./store/STORE_LISTING.md)), category, license (`MIT License` — see [`LICENSE`](./LICENSE)), screenshots, hosted HTTPS Privacy Policy URL, and Support URL.
   - In **Notes to Reviewers**, clarify:
     - Built-in shaders are 100% local with zero network requests; Custom AI is opt-in BYOK.
     - Testing steps: grant built-in site access under `about:addons` → **GravatarV2** → **Permissions** (or **Setup & Privacy → Grant Call Site Access**, which requests only the 13 built-in call-site patterns), open `https://webrtc.github.io/samples/src/content/getusermedia/gum/`, and click **Open camera** to see the live avatar stream. Custom/self-hosted HTTPS portals can be added per origin from the popup (**Enable on `<host>`**) or **Setup & Privacy → Custom Call Sites**.

8. **Submit for review**
   Once approved and signed by Mozilla, the add-on publishes publicly for free on `addons.mozilla.org`.

---

## 3. Apple App Store (Safari Web Extension — macOS & iOS/iPadOS)

### Prerequisites
- Active **Apple Developer Program** membership (**$99/year**)
- A Mac with **Xcode** installed
- Access to **App Store Connect** (`https://appstoreconnect.apple.com/`)

### Steps

1. **Register unique Bundle Identifiers**
   In the Apple Developer Portal (**Certificates, Identifiers & Profiles → Identifiers**), register App IDs for the container app and its extension — for example:
   - macOS / iOS container app: `com.<yourdomain>.shaderavatar`
   - Safari Web Extension target: `com.<yourdomain>.shaderavatar.Extension`

2. **Build the Safari Web Extension and generate the Xcode project**
   ```bash
   SAFARI_BUNDLE_ID=com.<yourdomain>.shaderavatar ./build-extension.sh safari
   ```
   > **Overwrite warning:** [`scripts/build-safari.js`](./scripts/build-safari.js) invokes `xcrun safari-web-extension-converter --force`, which overwrites `safari/Shader Avatar/`. Once you customize signing, plists, or icons in Xcode, either back up your project changes or refresh only the web extension bundle with:
   > ```bash
   > ./build-extension.sh safari --no-xcode
   > ```
   > and sync the updated files from `dist/safari/web-extension/` into `safari/Shader Avatar/Shared (Extension)/Resources/`.

3. **Configure `safari/Shader Avatar/Shader Avatar.xcodeproj` in Xcode**
   - **Signing & Capabilities:** Select your Apple Developer **Team** on every target you plan to ship (`Shader Avatar (macOS)`, `Shader Avatar Extension (macOS)`, and — if shipping iOS — `Shader Avatar (iOS)` and `Shader Avatar Extension (iOS)`). Confirm **App Sandbox** is enabled on the Mac App Store targets.
   - **App Category & `Info.plist`:** Set **App Category** (`LSApplicationCategoryType`) on the macOS App target (it is not populated by default in `macOS (App)/Info.plist`; e.g., Utilities or Video). Add `<key>ITSAppUsesNonExemptEncryption</key><false/>` if applicable, or declare standard HTTPS-only encryption exemption in App Store Connect.
   - **Versions & Icons:** Confirm `MARKETING_VERSION` (`1.0.0`) and `CURRENT_PROJECT_VERSION` (build number, e.g., `1`) match across the container app and extension targets. Verify `Shared (App)/Assets.xcassets/AppIcon.appiconset` contains complete icons.
   - **macOS vs. iOS scope:** The converter generates both macOS and iOS targets. Test WebGL2 and WebRTC call flows on real iOS Safari before submitting the iOS target, or ship macOS first.

4. **Create the app record in App Store Connect**
   - Set **Pricing and Availability** to **Free ($0.00)** in your desired countries/regions.
   - Fill out the app name, subtitle, description (adapted from [`store/STORE_LISTING.md`](./store/STORE_LISTING.md)), keywords, platform screenshots, Support URL, and live HTTPS Privacy Policy URL.
   - Complete **App Privacy** nutrition labels (**Data Not Collected**).
   - Add **App Review Notes** explaining how to enable **GravatarV2** in **Safari → Settings → Extensions**, grant access on `https://webrtc.github.io/samples/src/content/getusermedia/gum/`, and confirm the live avatar stream. Note that built-in shaders make zero network requests and optional Custom AI uses user-provided BYOK endpoints.

5. **Archive and upload from Xcode**
   - Select the **Shader Avatar (macOS)** scheme with destination **Any Mac (Apple Silicon, Intel)** (and **Shader Avatar (iOS)** → **Any iOS Device** if shipping iOS).
   - Run **Product → Archive**.
   - In Xcode Organizer, select the archive and click **Distribute App → App Store Connect → Upload**.

6. **Submit for review**
   Wait for the build to finish processing in App Store Connect, select it on your app version page, and click **Submit for Review**.

> **Alternative direct macOS distribution:** Outside the Mac App Store, you can sign the macOS app with a **Developer ID Application** certificate and notarize it via `xcrun notarytool`. This still requires the $99/year Apple Developer Program membership.

---

## 4. Microsoft Edge Add-ons *(Optional Free Bonus)*

Edge users can already install directly from the Chrome Web Store, or you can publish natively on **Microsoft Edge Add-ons** for **$0** using the exact same `dist/cws/shader-avatar-cws-v1.0.2.zip` package:

1. Sign up for a free **Microsoft Partner Center** account and enroll in the Microsoft Edge program.
2. Create a new extension and upload `dist/cws/shader-avatar-cws-v1.0.2.zip`.
3. Reuse the listing copy, `store/assets/*` graphics, hosted HTTPS Privacy Policy URL, and Testing Instructions from [`store/STORE_LISTING.md`](./store/STORE_LISTING.md).
4. Set visibility to **Public** (free) and submit for review.

---

## Releasing Future Updates

1. Bump the target marketplace's version independently: `version` and `version_name` in [`extension/manifest.json`](./extension/manifest.json) for Chrome Web Store/Edge, `FIREFOX_EXTENSION_VERSION` in [`scripts/build-firefox.js`](./scripts/build-firefox.js) for Firefox AMO, and `SAFARI_EXTENSION_VERSION` in [`scripts/build-safari.js`](./scripts/build-safari.js) (plus `MARKETING_VERSION` / `CURRENT_PROJECT_VERSION` in Xcode) for Safari.
2. Run the test suite, type check, and build:
   ```bash
   deno test --allow-read
   deno check src/*.js src/pwa/*.js src/shaders/*.js src/llm/*.js src/extension/*.js scripts/*.js
   ./build-extension.sh
   ```
3. Verify the updated checksums in `dist/cws/release-manifest.json`, `dist/firefox/release-manifest.json`, and `dist/safari/release-manifest.json`.
4. Upload the new packages to each marketplace (including a fresh source ZIP for AMO if `page-bridge.js` changed).
5. If permissions or data handling changed, update [`store/PRIVACY_POLICY.md`](./store/PRIVACY_POLICY.md), [`store/privacy-policy.html`](./store/privacy-policy.html) (and its effective date), and your hosted HTTPS copy before submitting.
