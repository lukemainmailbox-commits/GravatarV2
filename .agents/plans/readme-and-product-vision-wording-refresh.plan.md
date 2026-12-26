# README & Product Vision Wording Refresh Plan

## Goal

Rewrite and restructure the framing, naming, and outdated sections of `README.md` and `PRODUCT_VISION.md` so both documents clearly reflect what **GravatarV2** has become—an open-source (MIT), 100% client-side, privacy-first audio-reactive WebGL2 call avatar browser extension paired with the companion **Shader Avatar** offline PWA and live sandbox—while preserving `PRODUCT_VISION.md`'s technical architecture and engineering invariants.

## Scope

### In Scope

- **Review and refresh `README.md`**:
  - Replace the legacy `# WebGL2 Audio-Reactive GLSL Shaders` heading and dense ~160-word opening wall of file paths with a crisp open-source product title (`# GravatarV2` with a clear subtitle), the MIT License badge, the Chrome Web Store link, and a concise 2–3 sentence plain-English explanation of what the project is, why it exists, and how **GravatarV2** (the repository and browser extension) relates to **Shader Avatar** (the companion offline PWA / live sandbox and shared WebGL2 engine).
  - Reorder sections to lead with the actual product:
    1. Why GravatarV2 / Key Capabilities
    2. Avatar Modes (4-mode table)
    3. Browser Extension (promoted from the bottom of the file, covering narrowed permissions, call/mic modes, live On/Off, true Pause/Freeze, Custom AI summary, and Chrome/Firefox/Safari availability)
    4. Companion Offline Web App & Live Sandbox (`src/pwa/`, audio & optional privacy-blurred camera layer, corrected local-run instructions, controls/shortcuts)
    5. Accessibility (WCAG 2.2 AA)
    6. Building, Testing & Development (consolidated commands, Project Structure, doc links, pre-push hooks)
    7. Contributing, Security & License
  - Fix stale or broken details:
    - Replace broken root `python3 -m http.server 8123` / `npx serve` local-run instructions (which no longer serve `src/pwa/index.html` at `/`) with `./run.sh` (and `./build-pwa.sh --serve`), pointing to `INSTALL.md` for full setup and GitHub Pages deployment.
    - Align Chrome Web Store extension name (`GravatarV2: Audio-Reactive Call Avatars`), current CWS version (`v1.0.2` / `dist/cws/shader-avatar-cws-v1.0.2.zip`; noting initial CWS launch December 25, 2026) vs Firefox package version (`v1.0.0` in `scripts/build-firefox.js`).
    - Update the `scripts/package-cws.js` description to reflect commit `d10c1af` (generates only the `128×128` store icon `store/assets/store-icon-128x128.png`, not multiple promo graphics).
    - Remove the commit-SHA-heavy `Recent Milestones` changelog section (leaving commit history to Git and GitHub Releases).
  - Preserve all links and badges asserted by `tests/open-source-docs.test.js`:
    - `[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)`
    - `./CONTRIBUTING.md`, `./CODE_OF_CONDUCT.md`, `./SECURITY.md`, `./LICENSE`

- **Review and refresh `PRODUCT_VISION.md`**:
  - Update the title and subtitle to `# GravatarV2 (Shader Avatar) — Product Vision & Engineering Reference` and frame it around the open-source browser call avatar extension and companion offline PWA rather than "the WebGL2 audio-reactive shader suite".
  - Rewrite Section 1's opening from aspirational shader-conversion language ("Turn the project's real-time WebGL2... fragment shaders into...") to present-tense product vision stating what GravatarV2 is today and clarifying the **GravatarV2** / **Shader Avatar** naming relationship.
  - Reorder Section 2 (`Product Surface (Current State)`) to lead with the flagship **Browser Extension (`extension/`)** followed by the **Companion Offline Web App & Live Sandbox (`src/pwa/`)**, replacing internal migration wording ("Ported extension Custom AI tab") and stale store titles (`GravatarV2 — Audio-reactive real-time shader avatars for browser calls` → `GravatarV2: Audio-Reactive Call Avatars`), and trimming repetitive implementation-history detail from the product overview.
  - Update Section 3 (`Three-Tier Client-Side Distribution Strategy & Roadmap`):
    - Update the Mermaid diagram and Tier 2 CWS status/version (`v1.0.2`, initial launch December 25, 2026).
    - Replace shipped `Active Plans` pointers to `.agents/plans/` under Tier 1 with concise planned enhancements (`16:9` Call HD, `?clean=1` clean-feed pop-out).
    - Remove the redundant `Recent Shipped Milestones` list that duplicates Section 2.
  - Preserve Sections 4–7 (architecture module map, `shader-prompt.js` pipeline, dual-world injection, storage security boundary, texture units, cross-browser details, all Section 6 media/UX engineering invariants, and Section 7 security/verification checklists), updating only the stale facts in Section 5:
    - `dist/cws/shader-avatar-cws-v1.0.2.zip` and `128×128` store icon generation (instead of `v1.0.0.zip` and multiple PNG graphics).
    - Remove the outdated Firefox AMO TODO to "Finalize the permanent `browser_specific_settings.gecko.id`" since `shader-avatar@luke-morgan.com` is already set in `scripts/build-firefox.js`.

### Out of Scope

- Creating a TDD plan file (explicitly excluded by the user).
- Editing code, `extension/manifest.json`, build scripts, `src/pwa/*`, or other markdown docs (`INSTALL.md`, `PUBLISHING.md`, `SHADER_PROMPT.md`, `CONTRIBUTING.md`, `store/*`) in this pass.
- Rewriting or removing the technical architecture or media/UX engineering invariants in `PRODUCT_VISION.md` Sections 4–7.
- Running unit tests directly (`deno test` / `./test.sh` — Luke runs tests manually).

## Steps

1. Confirm product naming convention (`GravatarV2` for the project/extension, `Shader Avatar` for the companion PWA/sandbox & shared engine) and approve this plan before editing.
2. Rewrite and reorganize `README.md` with the open-source product opening, extension-first structure, corrected `./run.sh` local-run steps, accurate build/store details (`v1.0.2` CWS / `v1.0.0` Firefox / `128×128` store icon), removal of the commit-SHA milestone log, and preserved MIT badge + community doc links.
3. Refresh `PRODUCT_VISION.md` (title/subtitle, Section 1 present-tense vision, Section 2 extension-first product surface & clean phrasing, Section 3 updated distribution roadmap & removal of shipped plan links/duplicate milestones, and Section 5 stale CWS/Firefox fact fixes) while keeping Sections 4, 6, and 7 engineering references and invariants intact.
4. Audit all relative links and required tokens across both edited files and run `deno fmt --check` and `git diff --stat`.
5. Hand off to Luke to run `tests/open-source-docs.test.js` (or `./test.sh`) and review the updated prose.

## Files Likely Touched

- `.agents/plans/readme-and-product-vision-wording-refresh.plan.md` (new — this plan)
- `README.md`
- `PRODUCT_VISION.md`

## Verification

- **Non-test checks (run during implementation)**:
  - Verify every relative markdown link in `README.md` and `PRODUCT_VISION.md` points to an existing file in the repo.
  - Verify `README.md` retains the exact MIT License badge and `./CONTRIBUTING.md`, `./CODE_OF_CONDUCT.md`, `./SECURITY.md`, and `./LICENSE` links expected by `tests/open-source-docs.test.js`.
  - Run `deno fmt --check` and inspect `git diff README.md PRODUCT_VISION.md` to confirm no engineering invariants were accidentally dropped.
- **Manual checks (for Luke to run after implementation)**:
  - `tests/open-source-docs.test.js` (or full `./test.sh`).
  - Read-through of `README.md` and `PRODUCT_VISION.md` for tone, branding clarity, and structure.
