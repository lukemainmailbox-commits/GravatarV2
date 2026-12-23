# Lint and Format Checks Plan

## Goal
Add zero-dependency code linting (`deno lint`) and formatting (`deno fmt`) configured via a root `deno.json`, resolve existing lint diagnostics, format scoped JS/JSON/YAML files, and enforce both checks in `.githooks/pre-push` and `.github/workflows/pr-checks.yml`.

## Scope

### In Scope
- Root `deno.json` configuring `lint` and `fmt` rules and exclusions.
- Fixing the 4 existing `deno lint` violations (unused imports, `no-this-alias`, `prefer-const`).
- Adding fail-fast `deno fmt --check` and `deno lint` steps to `.githooks/pre-push` before `./build.sh` and `./test.sh --check`.
- Adding fail-fast `deno fmt --check` and `deno lint` steps to `.github/workflows/pr-checks.yml` before `./build.sh`.
- Formatting scoped JavaScript, JSON, and workflow YAML files (`src/`, `scripts/`, `tests/`, `extension/*.js`, `extension/manifest.json`, `sw.js`, `deno.json`, `.github/workflows/*.yml`).
- Updating `tests/githooks.test.js` and `tests/pr-checks.test.js`, and adding `tests/code-quality-config.test.js`.
- Updating `README.md` to document formatting, linting, and the updated pre-push hook.
- Rebuilding generated artifacts via `./build.sh` after formatting so `sw.js` cache versioning and extension bundles stay in sync.

### Out of Scope
- Adding a `pre-commit` hook (user confirmed `pre-push` only).
- Modifying `setup-hooks.sh` or `test.sh`.
- Formatting HTML, CSS, or Markdown files (user confirmed JS, JSON, and workflow YAML only).
- Modifying or formatting generated files/directories (`dist/`, `safari/`, `store/assets/`, `extension/lib/`, `extension/page-bridge.js`, `.agents/`).
- Running `deno test` or `./test.sh` (Luke runs tests manually).

## Steps
1. Create `.agents/plans/lint-and-format-checks.plan.md`.
2. Create `deno.json` and confirm `fmt.exclude` skips HTML, CSS, Markdown, and generated paths.
3. Fix the 4 existing `deno lint` violations in `src/extension/popup-controller.js`, `tests/webext-api.test.js`, `tests/audio-capture.test.js`, and `tests/avatar-media-bridge.test.js`.
4. Update `.githooks/pre-push` to verify `deno` availability and run `deno fmt --check` and `deno lint` before `./build.sh` and `./test.sh --check`.
5. Update `.github/workflows/pr-checks.yml` to run `deno fmt --check` and `deno lint` after `Setup Deno` and before `Build project`.
6. Update `tests/githooks.test.js` and `tests/pr-checks.test.js`, and create `tests/code-quality-config.test.js`.
7. Update `README.md` testing and local git hooks sections.
8. Run `deno fmt` and `./build.sh`.
9. Verify with `deno fmt --check`, `deno lint`, `deno check`, `bash -n .githooks/pre-push`, and `git status --short`.

## Files Likely Touched
- `.agents/plans/lint-and-format-checks.plan.md` (new)
- `deno.json` (new)
- `src/extension/popup-controller.js`
- `tests/webext-api.test.js`
- `tests/audio-capture.test.js`
- `tests/avatar-media-bridge.test.js`
- `.githooks/pre-push`
- `.github/workflows/pr-checks.yml`
- `tests/githooks.test.js`
- `tests/pr-checks.test.js`
- `tests/code-quality-config.test.js` (new)
- `README.md`
- Formatted JS/JSON/YAML files across `src/`, `scripts/`, `tests/`, `extension/`, `sw.js`, `.github/workflows/`
- Generated artifacts updated by `./build.sh` (`extension/lib/`, `extension/page-bridge.js`, `sw.js`)

## Verification
- Automated (run directly):
  - `deno fmt --check`
  - `deno lint`
  - `deno check src/*.js src/shaders/*.js src/llm/*.js src/extension/*.js scripts/*.js`
  - `bash -n .githooks/pre-push`
  - `./build.sh`
  - `git status --short` (confirm no unintended HTML/CSS/MD changes)
- Manual (for Luke to run):
  - `tests/code-quality-config.test.js`
  - `tests/githooks.test.js`
  - `tests/pr-checks.test.js`
  - Full suite via `./test.sh --check`
