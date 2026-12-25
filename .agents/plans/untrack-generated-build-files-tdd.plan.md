# Untrack generated build files: TDD plan

Companion to [untrack-generated-build-files.plan.md](./untrack-generated-build-files.plan.md). It assumes Option A for `sw.js`.

## Tests to write first (red), then implement (green)

### 1. Gitignore covers generated output: `tests/code-quality-config.test.js`

- Happy: `.gitignore` lists `extension/lib/`, `extension/page-bridge.js`, `extension/icons/` and `icons/`.
- Sad: it does not ignore hand-authored files. `privacy.html`, `manifest.webmanifest`, `sw.js`, `extension/manifest.json` and `extension/popup.js` must not match any ignore rule.

### 2. PWA build leaves `sw.js` alone: `tests/pwa-service-worker.test.js` or `tests/pwa-package.test.js`

- Happy: after `buildPwa()`, `dist/pwa/sw.js` has a 12-hex `CACHE_VERSION` that matches `release-manifest.json`'s `cacheVersion`.
- Happy: the root `sw.js` bytes are identical before and after `buildPwa()`.
- Sad: `stampSwCacheVersion` throws or reports clearly when the `CACHE_VERSION` line is missing from the template.
- Edge: two builds of unchanged sources produce the same hash (deterministic).

### 3. Extension build produces everything from `src/`: `tests/extension-package.test.js`

- Happy: after `buildExtension()`, every `LIB_FILES` destination exists and equals its source.
- Happy: `extension/page-bridge.js` and the four icon sizes exist and are valid.
- Sad: `buildExtension()` fails with a clear error if a listed `src/` file is missing.
- Remove the static "extension/lib/ modules stay synced with src/" test. The build-time equality check above replaces it.

### 4. Build runs before tests: `tests/test-script.test.js`, `tests/githooks.test.js`, `tests/pr-checks.test.js`

- `test.sh`, the pre-push hook and `pr-checks.yml` all run `./build.sh` before `deno test`.
- The deploy workflow still builds before packaging `dist/pwa`.

### 5. Repo hygiene: add to `tests/open-source-docs.test.js` (or a new test)

- Happy: `CONTRIBUTING.md` and `INSTALL.md` mention building the extension before loading it unpacked.

## Order

1. Write tests 1 to 5. They should fail against the current code.
2. Change `.gitignore` and `scripts/build-pwa.js`, and remove the old sync test.
3. Update the docs.
4. Untrack the generated files with `git rm -r --cached`.
5. Luke runs the tests, because the rules say I don't run them.
