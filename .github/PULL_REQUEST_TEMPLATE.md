## Summary

<!-- Briefly describe what this pull request changes and why. -->

## Related Issue

<!-- Link an issue if applicable, e.g. Closes #123 -->

## Type of Change

- [ ] Bug fix
- [ ] New feature
- [ ] Refactor / code quality
- [ ] Documentation / community files
- [ ] Build, CI, or packaging

## Checklist

- [ ] Used pre-push githooks (`.githooks/pre-push` via `./setup-hooks.sh`) — _checking this box
      covers all automated PR checks below_
- [ ] `deno fmt --check` passes
- [ ] `deno lint` passes
- [ ] `./build.sh` runs cleanly (when changing `src/`, `extension/`, `index.html`, `docs.html`, or
      `privacy.html`)
- [ ] `deno check src/*.js src/shaders/*.js src/llm/*.js src/extension/*.js scripts/*.js` passes
- [ ] `deno test --allow-read` passes (or new deterministic unit tests added in `tests/`)
- [ ] Privacy, MV3 isolation, and WCAG 2.2 AA accessibility boundaries are preserved
- [ ] Documentation updated if behavior, controls, or build steps changed

By submitting this pull request, I confirm my contribution is made under the
[MIT License](https://github.com/lukemainmailbox-commits/GravatarV2/blob/main/LICENSE).
