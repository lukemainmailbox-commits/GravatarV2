# Security Policy

## Supported Versions

Security fixes are provided for the latest release on the following branch:

| Version | Supported |
| --- | --- |
| `1.0.x` | Yes |
| `< 1.0` | No |

---

## Reporting a Vulnerability

Please do **not** report security vulnerabilities through public GitHub issues, pull requests, or discussions.

Instead, report vulnerabilities privately using **GitHub Security Advisories** (Private Vulnerability Reporting):

- [Submit a private security advisory](https://github.com/lukemainmailbox-commits/GravatarV2/security/advisories/new)

When reporting a vulnerability, please include as much of the following as possible:

- **Affected target:** Web App / Offline PWA, Chrome/Edge/Brave/Arc extension, Firefox extension, or Safari extension (macOS/iOS)
- **Environment:** Browser version, OS version, and extension/app version
- **Reproduction steps:** Clear steps or a minimal proof of concept
- **Potential impact:** What an attacker could read, modify, or bypass

Maintainers will review reports privately and work to confirm, triage, and coordinate a fix before public disclosure.

---

## Security Architecture & Scope

Shader Avatar is designed around a local-only, least-privilege security model:

- **100% client-side media processing:** All WebGL2 rendering, FFT/waveform audio analysis, and optional camera blurring run locally on the user's device with zero developer servers or telemetry.
- **Manifest V3 isolation & CSP:** Extension pages enforce `script-src 'self'; object-src 'none'; base-uri 'none'`. The `MAIN`-world virtual media bridge (`extension/page-bridge.js`) communicates with `extension/content-script.js` over an authenticated `MessageChannel` / per-document session token and never bundles `src/llm/*` or accesses `storage.local` or LLM API keys.
- **Hardware-enforced camera privacy blur:** When the camera layer blur option is enabled, `CAMERA_PREP_FRAGMENT_SHADER` downsamples and blurs frames before any built-in or custom shader can sample camera pixels.
- **Custom AI GLSL safety:** Static validation (`src/shaders/custom-shader-validator.js`) enforces GLSL ES 3.00 structure, a 24 KB size cap, and rejects `#extension` directives and unbounded loops. Optional LLM host access is requested on-demand through `optional_host_permissions`.
- **Credential boundaries:** Optional BYOK API keys stay strictly in `storage.local` (in the extension) or page memory (in the web demo)—never synced to `storage.sync` and never included in exported JSON profiles.
