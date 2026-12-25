# Move PWA Source Code into src/pwa/ — TDD Implementation Plan

> Specification / natural language plan: [move-pwa-source-to-src-pwa.plan.md](./move-pwa-source-to-src-pwa.plan.md)

## Goal

Implement [move-pwa-source-to-src-pwa.plan.md](./move-pwa-source-to-src-pwa.plan.md) using strict **Red → Green → Refactor** TDD so every moved source path, build-script resolution invariant, clean-template `sw.js` invariant, `.gitignore` entry, shell script, git hook, CI gate, and documentation contract is covered by deterministic Deno tests.

## Scope

### In Scope
- Move tracked root PWA files (`index.html`, `docs.html`, `privacy.html`, `manifest.webmanifest`, `sw.js`, `styles/site.css`) and PWA-only JS modules (`src/pwa-register.js`, `src/site-config.js`, `src/site-ui.js`, `src/docs-search.js`) into `src/pwa/`; remove empty root `styles/` and untracked root `icons/`; update `.gitignore` (`icons/` → `src/pwa/icons/`).
- Update imports in `src/pwa/index.html`, `src/pwa/docs.html`, `src/pwa/privacy.html`, and precache paths in `src/pwa/sw.js` (keeping `CACHE_VERSION = "000000000000"`).
- Add `PWA_SRC_DIR`, `resolvePwaSourceUrl()`, `normalizeRelPath()` root-escape guard, triple-mode `auditPwa()`, and updated `buildPwa()` paths (stamping `CACHE_VERSION` strictly into `dist/pwa/sw.js`) in `scripts/build-pwa.js`.
- Update `build-pwa.sh`, `run.sh`, `test.sh`, `format.sh`, `.githooks/pre-push`, `.github/workflows/deploy-pages.yml`, `.github/workflows/pr-checks.yml`, and `.github/PULL_REQUEST_TEMPLATE.md`.
- Update documentation: `README.md`, `INSTALL.md`, `PUBLISHING.md`, `PRODUCT_VISION.md`, `CONTRIBUTING.md`, and `SHADER_PROMPT.md`.
- Update all 15 affected existing test suites and create `tests/run-script.test.js`.
- Rebuild `dist/pwa/` via `./build-pwa.sh`.

### Out of Scope
- Moving shared `src/` core modules or `src/extension/`.
- Moving `extension/` or changing extension build scripts (`scripts/build-extension.js`, `scripts/build-firefox.js`, `scripts/build-safari.js`, `scripts/package-cws.js`).
- Changing runtime PWA behavior, UI markup, CSS styling, or GitHub Pages URLs.
- Editing historical `.agents/plans/` files.
- Running automated tests during agent execution (Luke runs tests manually per Coding Harness rules).

---

## Requirements Traceability Matrix

| ID | Requirement / Behavior | TDD Phase | Source File(s) | Target Test File(s) |
| --- | --- | --- | --- | --- |
| `PWA-DIR-1` | Relocate tracked root PWA files & 4 PWA-only JS modules into `src/pwa/`, update `./` imports & `src/pwa/sw.js` precache list, remove root duplicates, update `.gitignore` | Phase 1 | `.gitignore`, `src/pwa/{index,docs,privacy}.html`, `src/pwa/manifest.webmanifest`, `src/pwa/sw.js`, `src/pwa/styles/site.css`, `src/pwa/{pwa-register,site-config,site-ui,docs-search}.js` | `tests/pwa-register.test.js`, `tests/site-config.test.js`, `tests/site-ui.test.js`, `tests/docs-search.test.js`, `tests/src-jsdoc-contract.test.js`, `tests/accessibility.test.js`, `tests/shader-contract.test.js`, `tests/avatar-media-bridge.test.js`, `tests/pwa-service-worker.test.js`, `tests/open-source-docs.test.js`, `tests/code-quality-config.test.js` |
| `PWA-DIR-2` | `scripts/build-pwa.js` exports `PWA_SRC_DIR` & `resolvePwaSourceUrl()`, rejects invalid/escaping paths, supports triple-mode `auditPwa()`, generates `src/pwa/icons/`, stages flat `dist/pwa/`, and never rewrites tracked `src/pwa/sw.js` | Phase 2 | `scripts/build-pwa.js` | `tests/pwa-package.test.js` |
| `PWA-DIR-3` | `build-pwa.sh` references `src/pwa/`; `run.sh` delegates directly to `build-pwa.sh --serve` with `--pwa` backward compatibility and strict validation; `format.sh` updates usage example | Phase 3 | `build-pwa.sh`, `run.sh`, `format.sh` | `tests/github-pages.test.js`, `tests/run-script.test.js`, `tests/format-script.test.js` |
| `PWA-DIR-4` | `test.sh` checks `src/pwa/icons/icon-192.png` and includes `src/pwa/*.js`; `.githooks/pre-push`, CI workflows, and PR template include `src/pwa/` & `src/pwa/*.js` | Phase 4 | `test.sh`, `.githooks/pre-push`, `.github/workflows/deploy-pages.yml`, `.github/workflows/pr-checks.yml`, `.github/PULL_REQUEST_TEMPLATE.md` | `tests/test-script.test.js`, `tests/githooks.test.js`, `tests/github-pages.test.js`, `tests/pr-checks.test.js`, `tests/open-source-docs.test.js` |
| `PWA-DIR-5` | Project documentation reflects `src/pwa/` paths, links, gitignored `src/pwa/icons/`, clean `src/pwa/sw.js` template, and `./run.sh` / `deno check` commands | Phase 5 | `README.md`, `INSTALL.md`, `PUBLISHING.md`, `PRODUCT_VISION.md`, `CONTRIBUTING.md`, `SHADER_PROMPT.md` | `tests/open-source-docs.test.js` |
| `PWA-DIR-6` | Rebuilt `dist/pwa/` bundle passes `auditPagesBundle()` with regenerated `src/pwa/icons/` and stamped `dist/pwa/sw.js` while tracked `src/pwa/sw.js` stays clean; format, lint, and type-check clean | Phase 6 | `src/pwa/icons/*`, `dist/pwa/*` | `tests/pwa-package.test.js` |

---

## TDD Workflow & Harness Rules

1. **Red**: Write or update deterministic `Deno.test` assertions for each phase before making the corresponding implementation edit.
2. **Green**: Make the smallest clean change that satisfies the phase's tests while keeping `dist/pwa/` flat and subpath-safe.
3. **Refactor**: Keep code and comments minimal (no file header comments, no stale root files or dead references).
4. **Manual Test Execution**: Per Luke's Coding Harness, do **not** run `deno test` or `./test.sh` yourself; report the test files and exact commands for Luke to run manually.

---

## Ordered Phased TDD Implementation Steps

### Phase 1: Relocate PWA Source Tree, Update Local Imports & `.gitignore` (`PWA-DIR-1`)
**Target Source**: `.gitignore`, `src/pwa/index.html`, `src/pwa/docs.html`, `src/pwa/privacy.html`, `src/pwa/manifest.webmanifest`, `src/pwa/sw.js`, `src/pwa/styles/site.css`, `src/pwa/pwa-register.js`, `src/pwa/site-config.js`, `src/pwa/site-ui.js`, `src/pwa/docs-search.js`
**Target Tests**: `tests/pwa-register.test.js`, `tests/site-config.test.js`, `tests/site-ui.test.js`, `tests/docs-search.test.js`, `tests/src-jsdoc-contract.test.js`, `tests/accessibility.test.js`, `tests/shader-contract.test.js`, `tests/avatar-media-bridge.test.js`, `tests/pwa-service-worker.test.js`, `tests/open-source-docs.test.js`, `tests/code-quality-config.test.js`

#### Red — Tests to Update First
- **Happy paths**:
  - Update module import specifiers to `../src/pwa/*.js` in `tests/pwa-register.test.js`, `tests/site-config.test.js`, `tests/site-ui.test.js`, and `tests/docs-search.test.js`.
  - Update `MODULE_SPECS` paths in `tests/src-jsdoc-contract.test.js` for the 4 moved modules (`src/pwa/site-config.js`, `src/pwa/pwa-register.js`, `src/pwa/site-ui.js`, `src/pwa/docs-search.js`).
  - Update file URLs in `tests/accessibility.test.js`, `tests/shader-contract.test.js`, `tests/avatar-media-bridge.test.js`, and `tests/open-source-docs.test.js` to read `src/pwa/index.html`, `src/pwa/docs.html`, `src/pwa/privacy.html`, and `src/pwa/styles/site.css`.
  - Update `SW_URL` in `tests/pwa-service-worker.test.js` to `../src/pwa/sw.js` and assert precached URLs use `site-config.js`, `site-ui.js`, `docs-search.js` (no `src/` prefix for PWA-local modules) while shared core modules remain `src/*`.
  - Update `tests/code-quality-config.test.js`:
    - `SOURCE_PATHS`: `"sw.js"` → `"src/pwa/sw.js"`
    - `GITIGNORED_GENERATED_PATHS`: `"icons/"` → `"src/pwa/icons/"`
    - `HAND_AUTHORED_PATHS`: `"sw.js"`, `"privacy.html"`, `"manifest.webmanifest"` → `"src/pwa/sw.js"`, `"src/pwa/privacy.html"`, `"src/pwa/manifest.webmanifest"`
- **Sad / edge paths**:
  - Verify `tests/pwa-service-worker.test.js` keeps offline secondary navigation isolation, scope-prefix boundary checks, and cross-origin POST bypass assertions against `src/pwa/sw.js`.
  - Verify `tests/code-quality-config.test.js` fails if `.gitignore` still ignores root `icons/` instead of `src/pwa/icons/` or accidentally ignores hand-authored `src/pwa/` files.

#### Green — Implementation Changes
- Move the 6 tracked root PWA files (`index.html`, `docs.html`, `privacy.html`, `manifest.webmanifest`, `sw.js`, `styles/site.css`) and the 4 tracked PWA-only JS modules (`src/pwa-register.js`, `src/site-config.js`, `src/site-ui.js`, `src/docs-search.js`) into `src/pwa/` via `git mv`.
- Remove empty root `styles/` and untracked root `icons/`; update `.gitignore` from `icons/` to `src/pwa/icons/`.
- Update `./src/site-ui.js` → `./site-ui.js` in `src/pwa/{index,docs,privacy}.html` and `./src/docs-search.js` → `./docs-search.js` in `src/pwa/docs.html`.
- Update the 4 PWA-local entries in `src/pwa/sw.js` `PRECACHE_ASSETS` to `./pwa-register.js`, `./site-config.js`, `./site-ui.js`, and `./docs-search.js`, preserving `CACHE_VERSION = "000000000000"`.

---

### Phase 2: `scripts/build-pwa.js` Dual-Root Source Resolution (`PWA-DIR-2`)
**Target Source**: `scripts/build-pwa.js`
**Target Tests**: `tests/pwa-package.test.js`

#### Red — Tests to Update / Write First
- **Happy paths**:
  - Import `PWA_SRC_DIR` and `resolvePwaSourceUrl` from `../scripts/build-pwa.js`.
  - Assert `PWA_SRC_DIR === "src/pwa/"`.
  - Assert `resolvePwaSourceUrl("index.html")` resolves to `src/pwa/index.html`, `resolvePwaSourceUrl("site-ui.js")` to `src/pwa/site-ui.js`, `resolvePwaSourceUrl("styles/site.css")` to `src/pwa/styles/site.css`, `resolvePwaSourceUrl("icons/icon-192.png")` to `src/pwa/icons/icon-192.png`, and `resolvePwaSourceUrl("src/audio-analysis.js")` to workspace-root `src/audio-analysis.js`.
  - Update `auditPwa` tests to read source files via `resolvePwaSourceUrl()` and assert `./pwa-register.js`, `./site-config.js`, `./site-ui.js`, and `./docs-search.js` appear in `result.moduleGraph` and `sw.js` `PRECACHE_ASSETS`.
  - Update icon verification test to read icons from `resolvePwaSourceUrl(spec.relPath)` (`src/pwa/icons/*.png`).
  - Assert `auditPwa()` succeeds in all three modes: default workspace source mode, built bundle mode (`dist/pwa/`), and virtual-FS mode.
- **Sad / edge paths**:
  - Assert `resolvePwaSourceUrl()` throws on non-string/empty input, leading `/` (e.g. `"/index.html"`), backslashes (e.g. `"icons\\icon-32.png"`), `..` traversal (e.g. `"../extension/manifest.json"`), and accidental double-prefixing (`"src/pwa/index.html"` or `"src/pwa"`).
  - Assert `auditPwa()` rejects a parent-directory import escape (e.g. `import "../audio-analysis.js"` in `index.html`) with a clear `PWA Audit` error instead of collapsing the path.
  - Assert `auditPwa()` rejects root-relative paths, missing manifest fields, missing icons, uncached transitive shared or PWA-local modules, and missing secondary page metadata.
  - Assert no stale root PWA files (`index.html`, `docs.html`, `privacy.html`, `manifest.webmanifest`, `sw.js`, `styles/`, `icons/`) exist at repo root.
  - Strengthen the clean-template `sw.js` test so `scripts/build-pwa.js` never writes to `wsUrl("sw.js")`, `wsUrl("src/pwa/sw.js")`, or `resolvePwaSourceUrl("sw.js")`.

#### Green — Implementation Changes
- Export `PWA_SRC_DIR = "src/pwa/"` and `resolvePwaSourceUrl(relPath)` with strict input validation.
- Update `normalizeRelPath(fromRelPath, specifier)` to throw a `PWA Audit` error when `..` attempts to pop an empty stack.
- Update `auditPwa(options = {})` to support virtual-FS readers, explicit `baseDirUrl` (`dist/pwa/`), and default `resolvePwaSourceUrl()` resolution; update the required transitive import check to `./pwa-register.js`.
- Update `buildPwa()` to generate icons under `src/pwa/icons/`, read `src/pwa/sw.js` and precached sources via `resolvePwaSourceUrl()`, compute `stampedSw` in memory without modifying `src/pwa/sw.js`, stage the flat bundle into `dist/pwa/`, and verify via `auditPagesBundle()`.

---

### Phase 3: Update `build-pwa.sh`, `run.sh` & `format.sh` (`PWA-DIR-3`)
**Target Source**: `build-pwa.sh`, `run.sh`, `format.sh`
**Target Tests**: `tests/github-pages.test.js`, `tests/run-script.test.js`, `tests/format-script.test.js`

#### Red — Tests to Write / Update First
- **Happy paths**:
  - Create `tests/run-script.test.js` verifying `run.sh` exists, is executable, uses `#!/usr/bin/env bash` and `set -euo pipefail`, accepts optional `--pwa` and `[port]`, and delegates directly to `exec "$ROOT_DIR/build-pwa.sh" --serve --port "$PORT"` (never serving `$ROOT_DIR` directly via `python3 -m http.server` or `npx serve`).
  - Update `tests/github-pages.test.js` to verify `build-pwa.sh` references `src/pwa/` source paths (`src/pwa/icons/`, `src/pwa/manifest.webmanifest`, `src/pwa/index.html`, `dist/pwa/sw.js`) and preserves `--subpath` validation and symlink cleanup.
  - Confirm `tests/format-script.test.js` stays green after updating `format.sh`'s usage example to `src/pwa/site-config.js`.
- **Sad / edge paths**:
  - In `tests/run-script.test.js`, assert `run.sh` rejects unknown options, extra positional arguments, and out-of-range/non-numeric ports (`< 1` or `> 65535`, non-digits).

#### Green — Implementation Changes
- Update `build-pwa.sh` `usage()` and status log messages to reference `src/pwa/icons/`, `dist/pwa/sw.js` (leaving `src/pwa/sw.js` clean), `src/pwa/manifest.webmanifest`, `src/pwa/index.html`, and `dist/pwa/`.
- Simplify `run.sh` to always delegate to `exec "$ROOT_DIR/build-pwa.sh" --serve --port "$PORT"` while keeping `--pwa` accepted as a backward-compatible no-op flag.
- Update `format.sh` usage example `./format.sh src/site-config.js` → `./format.sh src/pwa/site-config.js`.

---

### Phase 4: Update `test.sh`, `.githooks/pre-push`, CI Workflows & PR Template (`PWA-DIR-4`)
**Target Source**: `test.sh`, `.githooks/pre-push`, `.github/workflows/deploy-pages.yml`, `.github/workflows/pr-checks.yml`, `.github/PULL_REQUEST_TEMPLATE.md`
**Target Tests**: `tests/test-script.test.js`, `tests/githooks.test.js`, `tests/github-pages.test.js`, `tests/pr-checks.test.js`, `tests/open-source-docs.test.js`

#### Red — Tests to Update First
- Update `tests/test-script.test.js`:
  - Update `deno check` regex to expect `src/pwa/*.js`.
  - Update generated-icon guard regex to expect `! -f "$ROOT_DIR/src/pwa/icons/icon-192.png"`.
- Update `tests/githooks.test.js`:
  - Update `TYPECHECK_CMD` to `"deno check src/*.js src/pwa/*.js src/shaders/*.js src/llm/*.js src/extension/*.js scripts/*.js"` (which checks parity across `.githooks/pre-push`, `.github/workflows/pr-checks.yml`, and `.github/PULL_REQUEST_TEMPLATE.md`).
- Update `tests/pr-checks.test.js` to expect `src/pwa/*.js` in the `deno check` command.
- Update `tests/github-pages.test.js` to expect `src/pwa/pwa-register.js`, `src/pwa/site-config.js`, `src/pwa/site-ui.js`, and `src/pwa/docs-search.js` in `deploy-pages.yml`'s `deno check` step.
- Verify `tests/open-source-docs.test.js` matches `PULL_REQUEST_TEMPLATE.md` required tokens after updating its build checklist note and `deno check` command.

#### Green — Implementation Changes
- Update `test.sh` generated-icon guard (`$ROOT_DIR/src/pwa/icons/icon-192.png`) and `deno check` command (`src/pwa/*.js`).
- Add `src/pwa/*.js` to `deno check` in `.githooks/pre-push`, `.github/workflows/pr-checks.yml`, and `.github/PULL_REQUEST_TEMPLATE.md`.
- Update the 4 PWA module paths in `.github/workflows/deploy-pages.yml`.
- Update the build checklist path note in `.github/PULL_REQUEST_TEMPLATE.md` to reference `src/` (including `src/pwa/`) and `extension/`.

---

### Phase 5: Update Project Documentation (`PWA-DIR-5`)
**Target Source**: `README.md`, `INSTALL.md`, `PUBLISHING.md`, `PRODUCT_VISION.md`, `CONTRIBUTING.md`, `SHADER_PROMPT.md`
**Target Tests**: `tests/open-source-docs.test.js`

#### Red — Tests to Check First
- Confirm `tests/open-source-docs.test.js` assertions for `README.md`, `INSTALL.md`, `PUBLISHING.md`, and `CONTRIBUTING.md` remain accurate and compatible with the updated `src/pwa/` paths, gitignored `src/pwa/icons/` note, and `deno check` command.

#### Green — Implementation Changes
- Update `README.md`: intro summary, running section (`./run.sh` builds/serves `dist/pwa/`), project tree (`src/pwa/` and gitignored `src/pwa/icons/`), `build-pwa.sh` note, `pre-push` hook summary, and `deno check` / `deno doc` commands.
- Update `INSTALL.md`: `src/pwa/` paths, `./src/pwa/docs.html` and `./src/pwa/privacy.html` links, clean `src/pwa/sw.js` template → `dist/pwa/sw.js`, and `./run.sh` description.
- Update `PUBLISHING.md`: `./src/pwa/privacy.html` and `./src/pwa/site-config.js` links, plus `src/pwa/*.js` in both `deno check` snippets.
- Update `PRODUCT_VISION.md`: all PWA file paths (`src/pwa/*`, `src/pwa/icons/`), clean `src/pwa/sw.js` note, and `deno check` references.
- Update `CONTRIBUTING.md`: `src/pwa/icons/` gitignored output note, `src/pwa/` subpath-safe URLs note, and `deno check` command (`src/pwa/*.js`).
- Update `SHADER_PROMPT.md`: `[src/pwa/index.html](./src/pwa/index.html)` link and path references.

---

### Phase 6: Rebuild PWA Bundle & Static Verification (`PWA-DIR-6`)
**Target Source**: `src/pwa/icons/*.png` (gitignored), `dist/pwa/*` (gitignored)
**Target Tests**: `tests/pwa-package.test.js`

#### Green / Verify Build & Static Gates
- Run `./build-pwa.sh` to regenerate gitignored `src/pwa/icons/`, stage the flat `dist/pwa/` bundle with stamped `dist/pwa/sw.js`, and execute `auditPagesBundle()`.
- Confirm `git diff src/pwa/sw.js` shows no build-time mutation of `CACHE_VERSION`.
- Run `deno fmt --check`, `deno lint`, and `deno check src/*.js src/pwa/*.js src/shaders/*.js src/llm/*.js src/extension/*.js scripts/*.js`.
- Report updated test files and commands for Luke to run manually (do not execute `deno test` / `./test.sh`).

---

## Files / Areas Likely to Be Touched

- **Moved to `src/pwa/`**: `index.html`, `docs.html`, `privacy.html`, `manifest.webmanifest`, `sw.js`, `styles/site.css`, `src/pwa-register.js`, `src/site-config.js`, `src/site-ui.js`, `src/docs-search.js`
- **Gitignore, scripts, hooks & CI**: `.gitignore`, `scripts/build-pwa.js`, `build-pwa.sh`, `run.sh`, `test.sh`, `format.sh`, `.githooks/pre-push`, `.github/workflows/deploy-pages.yml`, `.github/workflows/pr-checks.yml`, `.github/PULL_REQUEST_TEMPLATE.md`
- **Docs**: `README.md`, `INSTALL.md`, `PUBLISHING.md`, `PRODUCT_VISION.md`, `CONTRIBUTING.md`, `SHADER_PROMPT.md`
- **Tests (15 updated + 1 new)**: `tests/pwa-package.test.js`, `tests/pwa-service-worker.test.js`, `tests/accessibility.test.js`, `tests/shader-contract.test.js`, `tests/avatar-media-bridge.test.js`, `tests/open-source-docs.test.js`, `tests/pwa-register.test.js`, `tests/site-config.test.js`, `tests/site-ui.test.js`, `tests/docs-search.test.js`, `tests/src-jsdoc-contract.test.js`, `tests/github-pages.test.js`, `tests/pr-checks.test.js`, `tests/test-script.test.js`, `tests/githooks.test.js`, `tests/code-quality-config.test.js`, and new `tests/run-script.test.js`

## Verification

- **Manual test commands for Luke**:
  - `./build.sh`
  - `./format.sh --check` (or `deno fmt --check`)
  - `deno lint`
  - `./test.sh --check` (or `deno test --allow-read`)
- **Manual browser checks**:
  - `./run.sh` → open `http://localhost:8123/` and verify landing page, 4-mode WebGL2 demo, `docs.html`, `privacy.html`, zero 404s, and **Offline ready** status.
  - `./build-pwa.sh --serve --subpath Shader-Avatar-Manager` → open `http://localhost:8123/Shader-Avatar-Manager/` and verify subpath-relative assets and offline reload.
