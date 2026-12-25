# Contributing to Shader Avatar

Thank you for your interest in contributing to **Shader Avatar**! This guide covers local setup, quality checks, and project guidelines.

By participating in this project, you agree to abide by the [Code of Conduct](./CODE_OF_CONDUCT.md). To report a security vulnerability, please follow [SECURITY.md](./SECURITY.md) instead of opening a public issue. All contributions are submitted under the [MIT License](./LICENSE).

---

## Prerequisites

- **Deno (v2.x):** Required for builds, formatting, linting, type-checking, and tests (zero npm runtime dependencies).
- **Python 3 or Node.js (`npx`):** Used to serve the local PWA over HTTP (`./run.sh` or `./build-pwa.sh --serve`) and optionally for `web-ext lint`.
- **Xcode (macOS only, optional):** Required only when generating or building the Safari Web Extension wrapper project.

---

## Getting Started

1. **Clone the repository:**
   ```bash
   git clone https://github.com/lukemainmailbox-commits/GravatarV2.git
   cd GravatarV2
   ```
2. **Enable the local pre-push hook (recommended):**
   ```bash
   ./setup-hooks.sh
   ```
   This configures `core.hooksPath=.githooks` so every push runs formatting, linting, the build, type-checking, and the test suite automatically.
3. **Run the local web app / PWA:**
   ```bash
   ./run.sh
   # or build and serve dist/pwa/ on http://localhost:8123:
   ./build-pwa.sh --serve
   ```
4. **Build all targets (PWA + Chrome, Firefox, and Safari extensions):**
   ```bash
   ./build.sh
   ```
   You can also build individual targets with `./build-pwa.sh` or `./build-extension.sh`.

---

## Quality Gates

Before opening a pull request, run the same checks enforced by `.githooks/pre-push` and `.github/workflows/pr-checks.yml`:

```bash
# Check formatting (run `deno fmt` to auto-fix)
deno fmt --check

# Lint JavaScript source, scripts, and tests
deno lint

# Rebuild generated assets (PWA + extensions)
./build.sh

# Type-check JSDoc annotations across src/ and scripts/
deno check src/*.js src/pwa/*.js src/shaders/*.js src/llm/*.js src/extension/*.js scripts/*.js

# Run the full unit and contract test suite
deno test --allow-read
# or: ./test.sh --check
```

---

## Project Guidelines

- **Zero external runtime dependencies:** Use native browser APIs (ES modules, WebGL2, Web Audio) and Deno standard tools. Ask before proposing any new dependency or abstraction.
- **Privacy-first & MV3 security boundaries:**
  - Keep all rendering, audio analysis, and camera blurring 100% client-side with zero telemetry.
  - Never bundle `src/llm/*` or `src/audio-capture.js` into `extension/page-bridge.js`.
  - Keep custom GLSL and optional LLM API keys strictly in `storage.local` (or in-memory on the web demo)—never in `storage.sync` or exported JSON profiles.
  - Preserve hardware-enforced camera blur (`CAMERA_PREP_FRAGMENT_SHADER`) whenever the camera layer blur toggle is enabled.
- **Accessibility (WCAG 2.2 AA):** Maintain semantic landmarks, matching visible labels and accessible names, `:focus-visible` outlines, forced-colors support, reduced-motion handling, and toggleable single-key shortcuts.
- **Generated files are not committed:** `extension/lib/`, `extension/page-bridge.js`, `extension/icons/`, and `src/pwa/icons/` are gitignored build outputs, and `dist/pwa/sw.js` is stamped at build time (leaving `src/pwa/sw.js` clean). Edit only `src/` (and the other hand-authored files), then run `./build.sh` (or `./build-pwa.sh` / `./build-extension.sh`) to regenerate them. `./test.sh` requires a prior build.
- **Write deterministic unit tests:** Add or update tests in `tests/` for both happy and sad paths whenever you add or change behavior. Tests must not rely on real time, randomness, network access, or execution order.
- **Subpath-safe web URLs:** Keep local links and asset references in `src/pwa/index.html`, `src/pwa/docs.html`, `src/pwa/privacy.html`, and `src/pwa/manifest.webmanifest` strictly `./`-relative so GitHub Pages subpath hosting continues to work.

---

## Submitting Issues & Pull Requests

- Browse or file issues at [GitHub Issues](https://github.com/lukemainmailbox-commits/GravatarV2/issues) using the provided bug report and feature request templates.
- Keep pull requests focused, small, and aligned with the codebase's existing style and conventions.
- Fill out the pull request template checklist and describe how you verified your changes (browser, OS, and test commands run).
- By submitting a pull request, you agree that your contributions will be licensed under the project's [MIT License](./LICENSE).
