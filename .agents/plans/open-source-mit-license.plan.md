# Open-Source MIT License Setup Plan

## Goal
Set up the project as open-source software under the MIT License (`Copyright (c) 2026 Shader Avatar Contributors`) with full GitHub community documentation, issue and PR templates, license links across docs and site pages, and contract tests.

## Scope

### In Scope
- Root `LICENSE` file (standard OSI MIT License, `Copyright (c) 2026 Shader Avatar Contributors`).
- Root community docs: `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md` (Contributor Covenant v2.1), and `SECURITY.md` (GitHub Private Vulnerability Reporting / Security Advisories only, no personal email).
- GitHub templates: `.github/ISSUE_TEMPLATE/config.yml`, `.github/ISSUE_TEMPLATE/bug_report.yml`, `.github/ISSUE_TEMPLATE/feature_request.yml`, and `.github/PULL_REQUEST_TEMPLATE.md`.
- Updates to `README.md` (MIT badge, project tree entries, Contributing/Security/License sections) and `PUBLISHING.md` (explicit MIT License note for AMO listing).
- MIT License footer links in `index.html`, `docs.html`, and `privacy.html` (plus FAQ note in `docs.html`), pointing to `https://github.com/lukemainmailbox-commits/GravatarV2/blob/main/LICENSE`.
- Contract tests in `tests/open-source-docs.test.js` covering happy path and guardrails (no personal emails or placeholders).
- Running `deno fmt`, `./build-pwa.sh`, `deno fmt --check`, `deno lint`, and `deno check`.

### Out of Scope
- Changing existing `Shader-Avatar-Manager/issues` URLs in `src/site-config.js`, `index.html`, `docs.html`, `privacy.html`, `INSTALL.md`, or `store/PRIVACY_POLICY.md`.
- Adding personal email addresses to any community or policy files.
- Running `deno test` or `./test.sh` (Luke runs tests manually).

## Steps
1. Create `.agents/plans/open-source-mit-license.plan.md`.
2. Create `LICENSE`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, and `SECURITY.md`.
3. Create `.github/ISSUE_TEMPLATE/config.yml`, `.github/ISSUE_TEMPLATE/bug_report.yml`, `.github/ISSUE_TEMPLATE/feature_request.yml`, and `.github/PULL_REQUEST_TEMPLATE.md`.
4. Update `README.md`, `PUBLISHING.md`, `index.html`, `docs.html`, and `privacy.html`.
5. Add `tests/open-source-docs.test.js`.
6. Run `deno fmt` and `./build-pwa.sh`, then verify with `deno fmt --check`, `deno lint`, `deno check`, and `git status --short`.

## Files Likely Touched
- `.agents/plans/open-source-mit-license.plan.md` (new)
- `LICENSE` (new)
- `CONTRIBUTING.md` (new)
- `CODE_OF_CONDUCT.md` (new)
- `SECURITY.md` (new)
- `.github/ISSUE_TEMPLATE/config.yml` (new)
- `.github/ISSUE_TEMPLATE/bug_report.yml` (new)
- `.github/ISSUE_TEMPLATE/feature_request.yml` (new)
- `.github/PULL_REQUEST_TEMPLATE.md` (new)
- `README.md`
- `PUBLISHING.md`
- `index.html`
- `docs.html`
- `privacy.html`
- `sw.js` (updated by `./build-pwa.sh`)
- `tests/open-source-docs.test.js` (new)

## Verification
- Automated (run directly):
  - `deno fmt`
  - `./build-pwa.sh`
  - `deno fmt --check`
  - `deno lint`
  - `deno check src/*.js src/shaders/*.js src/llm/*.js src/extension/*.js scripts/*.js`
  - `git status --short`
- Manual (for Luke to run):
  - `tests/open-source-docs.test.js`
  - `tests/pwa-package.test.js`
  - `tests/accessibility.test.js`
  - `tests/site-config.test.js`
  - Full suite via `./test.sh --check`
