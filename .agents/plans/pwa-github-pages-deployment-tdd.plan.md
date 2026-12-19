# PWA GitHub Pages Deployment — TDD Implementation Plan

> Specification / architecture plan: [pwa-github-pages-deployment.plan.md](./pwa-github-pages-deployment.plan.md)

## Goal

Implement [pwa-github-pages-deployment.plan.md](./pwa-github-pages-deployment.plan.md) using strict **Red -> Green -> Refactor** TDD so the standalone offline PWA is reliably deployable to GitHub Pages via GitHub Actions with hardened Service Worker caching/scoping, subpath-safe asset auditing, `.nojekyll`-backed `dist/pwa/` bundle verification, and local subpath preview—without external runtime dependencies or regressions to existing browser extension targets.

## Scope

### In Scope

- **GitHub Actions Pages workflow** (`.github/workflows/deploy-pages.yml`): Automated `build` (Deno build, audit, PWA/shared-core tests, `deno check`, artifact upload on non-PR) and `deploy` (`actions/deploy-pages@v4`) jobs on `push` (`main`), `pull_request` (`main`), and `workflow_dispatch`.
- **Service Worker registration cache bypass** (`src/pwa-register.js`): Pass `updateViaCache: "none"` to `swContainer.register(...)` to bypass GitHub Pages' 10-minute HTTP cache on `sw.js`.
- **Service Worker redirect & scope-boundary hardening** (`sw.js`): Reject `response.redirected` in `isCacheableResponse()` and normalize `scopeUrl.pathname` with a trailing slash before `url.pathname.startsWith(scopePath)`.
- **Subpath-safe auditing, `.nojekyll` staging & post-stage verification** (`scripts/build-pwa.js`): Reject root-relative HTML attributes and module imports in `auditPwa()`, stage 0-byte `dist/pwa/.nojekyll` (recorded in `release-manifest.json`, excluded from `PRECACHE_ASSETS` and `CACHE_VERSION`), and add/export/invoke `auditPagesBundle(outDirUrl)`.
- **Local subpath preview** (`build-pwa.sh`): Add validated `--subpath <path>` option paired with `--serve` using a temporary symlink directory cleaned up via `trap`.
- **Deterministic Deno tests** (happy & sad paths): New `tests/github-pages.test.js` plus updates to `tests/pwa-register.test.js`, `tests/pwa-service-worker.test.js`, and `tests/pwa-package.test.js`.
- **Documentation sync**: `INSTALL.md`, `README.md`, and `PRODUCT_VISION.md`.

### Out of Scope

- Committing `dist/pwa/` to `main` or maintaining a `gh-pages` branch.
- Hardcoding `<base href>`, a SPA `404.html` redirect hack, absolute `og:url` / `og:image` tags, or a committed `CNAME` file.
- Modifying browser extension targets (`extension/`, `src/extension/`, `scripts/build-extension.js`, `dist/cws/`, `dist/firefox/`, `safari/`) or implementing future PWA features from [pwa-extension-parity.plan.md](./pwa-extension-parity.plan.md).
- Running extension packaging tests (`tests/cws-package.test.js`, `tests/firefox-extension.test.js`, `tests/safari-extension.test.js`) inside the Pages workflow.

---

## Requirements Traceability Matrix

| ID | Requirement / Risk | TDD Phase | Source File(s) | Target Test File(s) |
| --- | --- | --- | --- | --- |
| `GHP-1` | `updateViaCache: "none"` on Service Worker registration | Phase 1 | `src/pwa-register.js` | `tests/pwa-register.test.js` |
| `GHP-2` | Redirected response rejection (`!response.redirected`) and trailing-slash scope isolation | Phase 2 | `sw.js` | `tests/pwa-service-worker.test.js` |
| `GHP-3` | Root-relative URL/import rejection in `auditPwa()` | Phase 3 | `scripts/build-pwa.js` | `tests/pwa-package.test.js` |
| `GHP-4` | `.nojekyll` staging and post-stage `auditPagesBundle()` verification | Phase 3 | `scripts/build-pwa.js` | `tests/pwa-package.test.js` |
| `GHP-5` | GitHub Actions Pages workflow and local `--subpath` preview | Phase 4 | `.github/workflows/deploy-pages.yml`, `build-pwa.sh` | `tests/github-pages.test.js` |
| `GHP-6` | Fresh `dist/pwa/` staging and documentation sync | Phase 5 | `dist/pwa/*`, `INSTALL.md`, `README.md`, `PRODUCT_VISION.md` | `tests/pwa-package.test.js` |

---

## TDD Workflow & Harness Rules

1. **Red**: Write or update failing deterministic `Deno.test` cases (covering both happy paths and realistic sad/edge paths) in each phase's target test file(s) before changing production code.
2. **Green**: Implement the smallest production change needed to satisfy the tested behavior without refactoring unrelated code.
3. **Refactor**: Keep comments minimal and intent-focused; never add file header comments to new files (`tests/github-pages.test.js`, `.github/workflows/deploy-pages.yml`), and remove any existing top-of-file header comment if a modified file has one.
4. **Manual Verification Gate**: Per Luke's Coding Harness, the assistant writes/updates test files and production code without running `deno test` directly; Luke runs the listed `deno test --allow-read` and `deno check` commands manually.

---

## Ordered Phased TDD Implementation Steps

### Phase 1: Service Worker Registration Cache Bypass (`GHP-1`)
**Target Source**: `src/pwa-register.js`
**Target Tests**: `tests/pwa-register.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Update the default registration assertion to expect `swContainer.register("./sw.js", { scope: "./", updateViaCache: "none" })`.
  - Verify custom `swUrl` and `scope` overrides still preserve `updateViaCache: "none"`.
- **Sad / edge paths**:
  - Confirm unsupported `navigator.serviceWorker` and rejected `register()` calls remain safe no-ops without throwing.

#### Green — Implementation Changes
- Update `swContainer.register(swUrl, { scope, updateViaCache: "none" })` in `src/pwa-register.js`.

---

### Phase 2: Service Worker Redirect & Scope-Boundary Hardening (`GHP-2`)
**Target Source**: `sw.js`
**Target Tests**: `tests/pwa-service-worker.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - Same-origin assets inside subpath scope (`https://user.github.io/Shader-Avatar-Manager/`) and non-redirected `200` `basic` responses cache and serve normally.
  - A trailing-slash-less scope (`https://user.github.io/Shader-Avatar-Manager`) still matches `https://user.github.io/Shader-Avatar-Manager/index.html`.
- **Sad / edge paths**:
  - Redirected responses (`redirected: true`) on both `navigate` and asset fetches are **not** written into `CACHE_NAME`.
  - Sibling-repo requests sharing a path prefix (`https://user.github.io/Shader-Avatar-Manager-v2/index.html` when scope is `https://user.github.io/Shader-Avatar-Manager`) are ignored (`handled === false`).

#### Green — Implementation Changes
- Update `isCacheableResponse(response)` in `sw.js` to include `&& !response.redirected`.
- Normalize `scopeUrl.pathname` with a trailing slash (`const scopePath = scopeUrl.pathname.endsWith("/") ? scopeUrl.pathname : `${scopeUrl.pathname}/`;`) before checking `url.pathname.startsWith(scopePath)` in the `fetch` handler.

---

### Phase 3: Subpath-Safe URL Audit, `.nojekyll` Staging & `auditPagesBundle()` (`GHP-3`, `GHP-4`)
**Target Source**: `scripts/build-pwa.js`
**Target Tests**: `tests/pwa-package.test.js`

#### Red — Tests to Write First
- **Happy paths**:
  - `auditPwa()` passes on the workspace with relative `./` URLs, fragment links (`#main-content`), and external `https://` links (if any).
  - `auditPagesBundle(new URL("dist/pwa/", ROOT_URL))` passes, confirming `.nojekyll` exists (0 bytes), `release-manifest.json` includes `.nojekyll` with matching SHA-256, and every file in `dist/pwa/` is accounted for with zero stray files.
- **Sad / edge paths**:
  - `auditPwa()` rejects `index.html` containing `href="/icons/icon-32.png"`, `src="/src/pwa-register.js"`, or a `<script type="module">` / imported JS module containing `import ... from "/src/audio-analysis.js"`.
  - `auditPagesBundle()` (tested against a temp dir or injected reader/walker) rejects missing `.nojekyll`, missing `release-manifest.json`, stray unmanifested files (e.g., `README.md`, `.DS_Store`, `extension/manifest.json`), or corrupted file checksums.

#### Green — Implementation Changes
- Add root-relative URL and ES module import validation inside `auditPwa()` (ignoring `//` protocol-relative URLs and `#` fragment anchors).
- Stage a 0-byte `dist/pwa/.nojekyll` file in `buildPwa()` and record it in `dist/pwa/release-manifest.json` (keeping `.nojekyll` excluded from `sw.js` `PRECACHE_ASSETS` and `CACHE_VERSION` hashing).
- Implement and export `auditPagesBundle(outDirUrl)` in `scripts/build-pwa.js`, calling `auditPwa({ baseDirUrl: outDirUrl })`, checking `.nojekyll`, walking `outDirUrl` recursively, and asserting exact `release-manifest.json` size + SHA-256 parity with zero stray files.
- Call `await auditPagesBundle(outDirUrl)` at the end of `buildPwa()`.

---

### Phase 4: GitHub Actions Pages Workflow & Local `--subpath` Preview (`GHP-5`)
**Target Sources**: `.github/workflows/deploy-pages.yml`, `build-pwa.sh`
**Target Tests**: `tests/github-pages.test.js`

#### Red — Tests to Write First
- **Workflow contract tests**:
  - Verify `.github/workflows/deploy-pages.yml` exists and triggers on `push` (`main`), `pull_request` (`main`), and `workflow_dispatch`.
  - Verify top-level `permissions` is read-only (`contents: read`) and `pages: write` + `id-token: write` are scoped strictly to the `deploy` job (gated by `if: github.event_name != 'pull_request'`).
  - Verify `build` uses `denoland/setup-deno@v2`, runs `scripts/build-pwa.js`, runs PWA/shared-core tests and `deno check`, and gates `actions/configure-pages@v5` + `actions/upload-pages-artifact@v3` (`path: dist/pwa`) on non-PR events.
  - Verify `deploy` uses `actions/deploy-pages@v4`, concurrency preserves `cancel-in-progress: false` for non-PR deploys, and extension-only packaging tests (`tests/cws-package.test.js`, `tests/firefox-extension.test.js`, `tests/safari-extension.test.js`) are not invoked.
- **`build-pwa.sh` `--subpath` contract tests**:
  - Verify `--help` documents `--subpath`.
  - Verify subpath validation logic accepts valid subpaths (`Shader-Avatar-Manager`, `/Shader-Avatar-Manager/`, `org/app`) and rejects `--subpath` without `--serve`, empty values, `.` / `..` traversal segments, and invalid characters/whitespace.

#### Green — Implementation Changes
- Create `.github/workflows/deploy-pages.yml` with the `build` and `deploy` jobs specified in [pwa-github-pages-deployment.plan.md](./pwa-github-pages-deployment.plan.md).
- Update `build-pwa.sh` to parse and validate `--subpath <path>` / `--subpath=<path>`, require `--serve`, create a temporary symlink directory with `mktemp -d`, register an `EXIT INT TERM` cleanup trap, print `Open http://localhost:${PORT}/${subpath}/`, and serve the temp root directory.

---

### Phase 5: Bundle Rebuild & Documentation Sync (`GHP-6`)
- Run `./build-pwa.sh` so `sw.js` `CACHE_VERSION`, `dist/pwa/.nojekyll`, and `dist/pwa/release-manifest.json` are regenerated cleanly and pass `auditPagesBundle()`.
- Update `INSTALL.md`, `README.md`, and `PRODUCT_VISION.md` with one-time GitHub Pages settings (**Settings → Pages → Source: GitHub Actions**), automatic/manual deploys, cross-platform HTTPS install steps (Desktop Chromium, macOS Safari Add to Dock, iOS/iPadOS Add to Home Screen), custom domain/fork portability, and local `--subpath` verification.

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
3. Verify Manifest (`start_url`, `scope`, icons, shortcuts) and Service Worker scope (`http://localhost:8123/Shader-Avatar-Manager/`).
4. Wait for **Offline ready**, install the app, stop the server, and verify offline reload succeeds.

### GitHub Pages Post-Deploy Manual Check

1. Enable **Settings → Pages → Source: GitHub Actions** in GitHub repository settings.
2. Push/merge to `main` (or trigger `workflow_dispatch`).
3. Open `https://lukemainmailbox-commits.github.io/Shader-Avatar-Manager/`.
4. Verify HTTPS installation on Desktop Chromium, macOS Safari, and iOS/iPadOS, Mic & Camera permissions, offline launch, and **Reload to update** after a subsequent commit.
