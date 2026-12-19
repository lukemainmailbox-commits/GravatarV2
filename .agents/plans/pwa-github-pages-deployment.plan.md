# PWA GitHub Pages Deployment Plan

## Goal

Update the standalone offline Progressive Web App build, Service Worker, registration controller, GitHub Actions CI/CD workflow, and documentation so `dist/pwa/` deploys automatically and reliably to GitHub Pages (at `https://lukemainmailbox-commits.github.io/Shader-Avatar-Manager/`, any fork subpath, or a custom domain) with zero external runtime dependencies, fresh cache-busted offline updates, and full compatibility with the existing Chrome, Firefox, and Safari browser extension targets.

## Scope

### In Scope

- **GitHub Actions Pages workflow (`.github/workflows/deploy-pages.yml`)**: Automated `build` and `deploy` jobs using GitHub's official Pages actions (`actions/configure-pages@v5`, `actions/upload-pages-artifact@v3`, `actions/deploy-pages@v4`) with Deno (`denoland/setup-deno@v2`, `deno-version: v2.x`). Runs on `push` to `main` (build + audit + test + deploy), `pull_request` to `main` (build + audit + test only, never deploying or holding write permissions), and `workflow_dispatch` (manual deploy).
- **GitHub Pages bundle staging & post-stage audit (`scripts/build-pwa.js`)**:
  - Stage a 0-byte `.nojekyll` marker file in `dist/pwa/.nojekyll` and record it in `dist/pwa/release-manifest.json` (while keeping `.nojekyll` out of `sw.js` `PRECACHE_ASSETS` and `CACHE_VERSION` hashing).
  - Extend `auditPwa()` to reject root-relative URLs (`href="/..."`, `src="/..."`, and `import ... from "/..."` in `index.html` and imported ES modules) that work on `localhost` root but break under GitHub Pages project subpaths.
  - Add and export `auditPagesBundle(outDirUrl)` in `scripts/build-pwa.js`, invoked at the end of `buildPwa()` to verify the staged `dist/pwa/` directory directly (`auditPwa({ baseDirUrl: outDirUrl })`, `.nojekyll` presence, `release-manifest.json` SHA-256 parity, and zero stray repo files such as `extension/`, `tests/`, `scripts/`, `safari/`, `store/`, `.git/`, `.DS_Store`, or `README.md`).
- **Service Worker & registration GitHub Pages hardening (`src/pwa-register.js`, `sw.js`)**:
  - Pass `updateViaCache: "none"` to `swContainer.register(swUrl, { scope, updateViaCache: "none" })` in `src/pwa-register.js` so browsers bypass GitHub Pages' 10-minute `Cache-Control: max-age=600` header when checking for updated Service Workers.
  - Update `sw.js` `isCacheableResponse(response)` to reject redirected responses (`!response.redirected`) so Safari/WebKit never fails offline navigations with redirected-response errors.
  - Normalize `scopeUrl.pathname` in `sw.js` `fetch` scope matching to always end with `/` before `url.pathname.startsWith(scopePath)` so sibling repositories hosted on the same `*.github.io` origin (e.g., `/Shader-Avatar-Manager` vs `/Shader-Avatar-Manager-v2/`) cannot collide.
- **Local subpath preview helper (`build-pwa.sh`)**: Add an optional `--subpath <path>` flag paired with `--serve` (e.g., `./build-pwa.sh --serve --subpath Shader-Avatar-Manager`) using a strictly validated temporary symlink directory cleaned up via shell `trap` so developers can test subpath-hosted PWA install, shortcuts, and Service Worker scope locally before pushing.
- **Automated Deno tests (`tests/pwa-package.test.js`, `tests/pwa-register.test.js`, `tests/pwa-service-worker.test.js`, `tests/github-pages.test.js`)**: Cover happy and sad paths for workflow configuration, subpath-safe URL auditing, `auditPagesBundle()`, `updateViaCache: "none"`, `!response.redirected`, trailing-slash scope isolation, and `build-pwa.sh --subpath` validation.
- **Documentation (`INSTALL.md`, `README.md`, `PRODUCT_VISION.md`)**: Document one-time GitHub Pages settings setup (**Settings → Pages → Source: GitHub Actions**), automatic/manual deploys, cross-platform HTTPS PWA installation (Desktop Chromium, macOS Safari Add to Dock, iOS/iPadOS Add to Home Screen), custom domain & fork portability, and local `--subpath` verification.

### Out of Scope

- Committing `dist/pwa/` to `main` or maintaining a `gh-pages` branch (`dist/` remains gitignored; GitHub Actions deploys the audited build artifact directly).
- Hardcoding a repository-specific `<base href>` or SPA `404.html` redirect hack (the app uses hash routing `#horizon` / `#singularity` / `#voice` and relative `./` paths, keeping the exact same bundle portable across project subpaths, forks, custom domains, and localhost).
- Hardcoding absolute `og:url` / `og:image` tags or a committed `CNAME` file (custom domains are configured in GitHub Repository Settings and preserved automatically by `actions/deploy-pages`).
- Modifying browser extension targets (`extension/`, `src/extension/`, `scripts/build-extension.js`, `dist/cws/`, `dist/firefox/`, `safari/`) or implementing future PWA features from [pwa-extension-parity.plan.md](./pwa-extension-parity.plan.md) (though the workflow and dynamic `auditPwa()` graph will automatically carry those forward when implemented later).
- Running extension packaging tests (`tests/cws-package.test.js`, `tests/firefox-extension.test.js`, `tests/safari-extension.test.js`) inside the Pages workflow, since those tests inspect `dist/{cws,firefox,safari}` which are not built during a PWA-only deploy.

---

## Architecture & Key Technical Decisions

### 1. GitHub Actions Deployment Pipeline (`.github/workflows/deploy-pages.yml`)

- Top-level permissions: `contents: read`.
- Dynamic concurrency:
  - `group: "pages-${{ github.event_name == 'pull_request' && github.ref || 'deploy' }}"`
  - `cancel-in-progress: ${{ github.event_name == 'pull_request' }}`
  - Stale PR checks cancel quickly while production Pages deployments serialize safely (`cancel-in-progress: false`).
- `build` job (`ubuntu-latest`):
  1. `actions/checkout@v4`
  2. `denoland/setup-deno@v2` (`deno-version: v2.x`)
  3. `deno run --allow-read --allow-write scripts/build-pwa.js`
  4. PWA unit/contract/accessibility test gate:
     ```bash
     deno test --allow-read \
       tests/pwa-package.test.js \
       tests/pwa-service-worker.test.js \
       tests/pwa-register.test.js \
       tests/github-pages.test.js \
       tests/accessibility.test.js \
       tests/shader-contract.test.js \
       tests/audio-analysis.test.js \
       tests/audio-capture.test.js \
       tests/audio-gpu.test.js \
       tests/camera-capture.test.js \
       tests/camera-gpu.test.js
     ```
  5. JSDoc type-check gate:
     ```bash
     deno check \
       src/audio-analysis.js \
       src/audio-capture.js \
       src/audio-gpu.js \
       src/camera-capture.js \
       src/camera-gpu.js \
       src/pwa-register.js \
       src/shaders/avatar-shaders.js
     ```
  6. On non-PR events only (`if: github.event_name != 'pull_request'`): `actions/configure-pages@v5` and `actions/upload-pages-artifact@v3` with `path: dist/pwa`.
- `deploy` job (`ubuntu-latest`, `if: github.event_name != 'pull_request'`, `needs: build`):
  - Job-scoped permissions: `pages: write`, `id-token: write`.
  - Environment: `name: github-pages`, `url: ${{ steps.deployment.outputs.page_url }}`.
  - Step: `actions/deploy-pages@v4` (`id: deployment`).
- Automatic cache busting on CI: because `scripts/build-pwa.js` runs in CI before staging, any pushed change to `index.html`, `manifest.webmanifest`, or imported `src/` modules automatically stamps a fresh 12-char SHA-256 `CACHE_VERSION` into `dist/pwa/sw.js` even if `./build-pwa.sh` was not run locally first.

### 2. Self-Contained `dist/pwa/` Staging & Post-Stage Verification (`scripts/build-pwa.js`)

- Write a 0-byte `dist/pwa/.nojekyll` marker file alongside the precached assets and `sw.js`, and include `.nojekyll` in `dist/pwa/release-manifest.json`. Keep `.nojekyll` out of `sw.js` `PRECACHE_ASSETS` and `CACHE_VERSION` hashing.
- Extend `auditPwa()` to reject root-relative URLs that work on `localhost` root but break on project subpaths:
  - HTML attributes `href="/..."` and `src="/..."` in `index.html` (ignoring `//` protocol-relative URLs and `#` anchors).
  - Module imports `from "/..."` / `import "/..."` inside `index.html`'s `<script type="module">` block and every imported ES module in the graph.
- Add and export `auditPagesBundle(outDirUrl)`:
  - Runs `auditPwa({ baseDirUrl: outDirUrl })`.
  - Confirms `.nojekyll` exists in `outDirUrl`.
  - Walks `outDirUrl` recursively to verify every file matches `release-manifest.json` (byte length + SHA-256) with zero unmanifested/stray files (and zero `.DS_Store`, `extension/`, `tests/`, `scripts/`, `safari/`, `store/`, `.git/`, or `README.md`).
- Invoke `await auditPagesBundle(outDirUrl)` at the end of `buildPwa()`.

### 3. Service Worker & Registration Hardening for GitHub Pages (`src/pwa-register.js`, `sw.js`)

- In `src/pwa-register.js`, pass `updateViaCache: "none"` to `swContainer.register(swUrl, { scope, updateViaCache: "none" })` so browsers bypass GitHub Pages' default 10-minute `Cache-Control: max-age=600` header when checking for Service Worker updates.
- In `sw.js`:
  - Update `isCacheableResponse(response)` to require `!response.redirected` so Safari/WebKit never caches a redirected response that later fails offline navigations.
  - Normalize `scopeUrl.pathname` to end with `/` before checking `url.pathname.startsWith(scopePath)`:
    ```js
    const scopePath = scopeUrl.pathname.endsWith("/")
      ? scopeUrl.pathname
      : `${scopeUrl.pathname}/`;
    ```
    This prevents sibling repositories on the same `*.github.io` origin (e.g., `/Shader-Avatar-Manager` vs `/Shader-Avatar-Manager-v2/`) from colliding.

### 4. Local Subpath Preview (`build-pwa.sh`)

- Add `--subpath <path>` (and `--subpath=<path>`), valid only when `--serve` is set.
- Strip leading and trailing slashes, then validate segments against `^[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*$` (rejecting empty values, `..` traversal, `.` segments, or whitespace).
- Create a temporary directory with `mktemp -d`, symlink `<tmp>/<subpath> -> $ROOT_DIR/dist/pwa`, register an `EXIT INT TERM` cleanup trap, print `Open http://localhost:${PORT}/${subpath}/`, and serve `<tmp>` with `python3 -m http.server` (or `npx serve`).

### 5. Portability Across Subpaths, Forks, Custom Domains & Future Parity Updates

- All URLs remain strictly `./`-relative; `dist/pwa/` contains zero hardcoded hostnames or repository names.
- The identical bundle works at `https://lukemainmailbox-commits.github.io/Shader-Avatar-Manager/`, any GitHub fork, a custom domain, or `http://localhost:8123/`.
- When future features (such as [pwa-extension-parity.plan.md](./pwa-extension-parity.plan.md)) add modules to `index.html` and `sw.js`, `scripts/build-pwa.js` and `.github/workflows/deploy-pages.yml` pick them up automatically.

---

## Ordered Implementation Steps

1. **Harden `src/pwa-register.js`**: Pass `updateViaCache: "none"` in `swContainer.register(swUrl, { scope, updateViaCache: "none" })`.
2. **Harden `sw.js`**: Require `!response.redirected` in `isCacheableResponse(response)` and normalize `scopeUrl.pathname` with a trailing slash before `url.pathname.startsWith(scopePath)` in the `fetch` listener.
3. **Update `scripts/build-pwa.js`**: Add root-relative URL/import rejection to `auditPwa()`, stage 0-byte `dist/pwa/.nojekyll` (recorded in `release-manifest.json`, excluded from `PRECACHE_ASSETS` and `CACHE_VERSION`), and add/export/invoke `auditPagesBundle(outDirUrl)` at the end of `buildPwa()`.
4. **Add `--subpath <path>` support to `build-pwa.sh`**: Validate the subpath strictly, require `--serve`, serve via a temporary symlink directory, and clean up via `trap`.
5. **Create `.github/workflows/deploy-pages.yml`**: Add the `build` job (Deno build, audit, PWA/shared-core tests, `deno check`, and non-PR Pages artifact upload) and `deploy` job (`actions/deploy-pages@v4`).
6. **Rebuild `dist/pwa/`**: Run `./build-pwa.sh` to verify `.nojekyll`, `CACHE_VERSION`, `release-manifest.json`, and `auditPagesBundle()`.
7. **Write and update Deno tests** (without running them automatically — Luke runs tests manually): Create `tests/github-pages.test.js` and update `tests/pwa-package.test.js`, `tests/pwa-register.test.js`, and `tests/pwa-service-worker.test.js`.
8. **Update documentation**: Update `INSTALL.md`, `README.md`, and `PRODUCT_VISION.md` with GitHub Pages setup, automatic/manual deploys, cross-platform HTTPS PWA installation (Desktop Chromium, macOS Safari, iOS/iPadOS), custom domain/fork portability, and local `--subpath` testing.

---

## Files & Areas Likely to Be Touched

| Path | Action | Purpose |
| --- | --- | --- |
| `.github/workflows/deploy-pages.yml` | Create | Automated GitHub Actions build, audit, test, and Pages deploy pipeline |
| `src/pwa-register.js` | Edit | Add `updateViaCache: "none"` to Service Worker registration |
| `sw.js` | Edit | Reject redirected responses and normalize trailing-slash scope matching |
| `scripts/build-pwa.js` | Edit | Reject root-relative URLs/imports, stage `.nojekyll`, add `auditPagesBundle()` |
| `build-pwa.sh` | Edit | Add validated `--subpath <path>` preview option with `--serve` |
| `tests/github-pages.test.js` | Create | Workflow security/structure and `build-pwa.sh --subpath` validation tests |
| `tests/pwa-package.test.js` | Edit | Root-relative URL/import rejection and `auditPagesBundle()` tests |
| `tests/pwa-register.test.js` | Edit | Verify `updateViaCache: "none"` on default and custom registration options |
| `tests/pwa-service-worker.test.js` | Edit | Verify `!response.redirected` and trailing-slash sibling-repo scope isolation |
| `INSTALL.md` | Edit | GitHub Pages setup, live HTTPS install steps, and `--subpath` preview guide |
| `README.md` | Edit | Document GitHub Pages deployment workflow and live PWA hosting |
| `PRODUCT_VISION.md` | Edit | Update Tier 1 distribution status/notes for GitHub Pages deployment |

---

## Edge Cases & Pitfalls Addressed

- **GitHub Pages 10-minute HTTP cache on `sw.js`**: Passing `updateViaCache: "none"` ensures browsers detect new `CACHE_VERSION` stamps promptly on revisit.
- **Safari/WebKit redirected-response SW failure**: Rejecting `response.redirected` in `isCacheableResponse()` avoids caching responses that WebKit refuses to serve for navigation requests.
- **Shared `*.github.io` origin collisions**: Trailing-slash scope normalization prevents `/Shader-Avatar-Manager` from matching `/Shader-Avatar-Manager-v2/`, and `shaders-pwa-` cache prefixing prevents pruning sibling apps' caches.
- **Root-relative `/...` paths sneaking into `index.html` or `src/`**: `auditPwa()` fails loudly before deploy instead of shipping assets that 404 under a project subpath.
- **Extension packaging tests in PWA-only CI**: The workflow explicitly runs PWA and shared-core test suites so it does not fail looking for unbuilt `dist/{cws,firefox,safari}` artifacts.
- **PR security boundary**: `pages: write` and `id-token: write` live strictly on the `deploy` job, which is skipped on `pull_request` events; PRs only run read-only build/audit/test checks.
- **`--subpath` misuse or traversal**: `build-pwa.sh` requires `--serve` with `--subpath`, rejects empty values, `.`/`..` segments, and invalid characters, and always cleans up the temporary symlink directory via `trap`.

---

## Verification

### Automated Checks (Run Manually by Luke)

```bash
./build-pwa.sh
deno test --allow-read
deno check src/*.js src/shaders/*.js src/llm/*.js src/extension/*.js
```

### Local Subpath Manual Check

1. Run `./build-pwa.sh --serve --subpath Shader-Avatar-Manager`.
2. Open `http://localhost:8123/Shader-Avatar-Manager/`.
3. Verify in DevTools **Application**:
   - Manifest resolves `start_url`, `scope`, icons, and shortcuts under `/Shader-Avatar-Manager/`.
   - Service Worker scope is `http://localhost:8123/Shader-Avatar-Manager/`.
4. Wait for **Offline ready**, install the app, stop the server, and verify offline reload succeeds.

### GitHub Pages Post-Deploy Manual Check

1. In GitHub repository settings, enable **Settings → Pages → Source: GitHub Actions**.
2. Push/merge to `main` (or run the workflow manually via `workflow_dispatch`).
3. Open `https://lukemainmailbox-commits.github.io/Shader-Avatar-Manager/`.
4. Verify HTTPS installation on Desktop Chromium, macOS Safari (**File → Add to Dock…**), and iOS/iPadOS (**Share → Add to Home Screen**).
5. Confirm **Mic / Input** and **Camera** permissions work, offline launch works, and pushing a subsequent change surfaces **Reload to update**.
