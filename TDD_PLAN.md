# Test-Driven Development (TDD) Remediation & Implementation Plan

## 1. Executive Summary

This document defines an end-to-end **Test-Driven Development (TDD)** plan synthesizing **28 code-review findings** and **4 cross-platform architecture and distribution tracks** from every Markdown specification and audit in the project root:

| Source Document | Focus | Findings / Scope |
| --- | --- | --- |
| [EXTENSION_CAMERA_REVIEW.md](./EXTENSION_CAMERA_REVIEW.md) | Pre-shader physical camera capture pipeline | **9 findings** (`CAM-1` – `CAM-9`: 4 Critical, 3 High, 2 Medium) |
| [EXTENSION_SOUND_REVIEW.md](./EXTENSION_SOUND_REVIEW.md) | Pre-shader microphone & Web Audio pipeline | **9 findings** (`SND-1` – `SND-9`: 4 Critical, 3 High, 2 Medium) |
| [EXTENSION_CONTROLS_REVIEW.md](./EXTENSION_CONTROLS_REVIEW.md) | Popup UI, storage sync, messaging & mid-call controls | **10 findings** (`CTL-1` – `CTL-10`: 4 Critical, 3 High, 3 Medium) |
| [AVATAR_EXTENSION.md](./AVATAR_EXTENSION.md) | MV3 dual-world architecture, privacy-by-default & CWS build | `ARCH-1`, `ARCH-3` (CSP-safe `MAIN`/`ISOLATED` injection, keep-alive, privacy defaults) |
| [SAFARI_EXTENSION.md](./SAFARI_EXTENSION.md) | Safari 16.4–18+ compatibility & Xcode conversion | `ARCH-2` (`browser.*` adapter, `BRIDGE_PING` fallback, WebKit media/AudioContext rules, unsigned `xcodebuild`) |
| [DISTRIBUTION_PLAN.md](./DISTRIBUTION_PLAN.md) | Three-tier client-side distribution roadmap | `ARCH-4` (Tier 1 Installable PWA, Tier 2 Extension, Tier 3 macOS `CMIOExtension`) |
| [README.md](./README.md) | Standalone 5-shader web app, WCAG 2.2 AA & test commands | `ARCH-3` (standalone parity, WCAG 2.2 AA contracts, `deno test` / `deno check`) |

### Verified Project Baseline
- **Runtime & Test Runner**: Zero-dependency Deno (`deno test --allow-read`), using `Deno.test` and `node:assert/strict` with dependency-injected fakes/mocks. Baseline suite passes **67 tests across 14 test files** in [`tests/`](./tests/).
- **Type-Check Gate**: `deno check` validates JSDoc types across [`src/`](./src/) and [`scripts/`](./scripts/).
- **Build & Packaging Pipeline**:
  - [`scripts/build-extension.js`](./scripts/build-extension.js) bundles [`extension/page-bridge.js`](./extension/page-bridge.js), copies ES modules into `extension/lib/`, and generates icons.
  - [`scripts/package-cws.js`](./scripts/package-cws.js) audits MV3 security policies and builds `dist/cws/shader-avatar-cws-v1.0.0.zip` + `dist/cws/release-manifest.json`.
  - [`scripts/build-safari.js`](./scripts/build-safari.js) builds `dist/safari/web-extension/` + `dist/safari/release-manifest.json` and converts the Xcode project in `safari/Shader Avatar/`.
- **Host Account & Privilege Constraints**: Daily development runs under standard non-admin account `lukegaming` on macOS (Apple Silicon / M4). All Deno tests, extension builds, CWS packaging, and unsigned `xcodebuild` (`CODE_SIGNING_ALLOWED=NO`) execute in user space without `sudo`. Only Tier 3 OS-level `CMIOExtension` installation or `/Applications` operations require `su localadmin`.

---

## 2. TDD Workflow, Conventions & Definition of Done

Every fix or feature in this plan follows a strict **Red -> Green -> Refactor -> Bundle Sync -> Verify** loop:

```mermaid
flowchart LR
  RED["1. Red\nWrite failing Deno.test\nin tests/*.test.js"] --> GREEN["2. Green\nImplement minimal fix\nin src/ or extension/"]
  GREEN --> REFACTOR["3. Refactor\nExtract shared helpers\nand JSDoc types"]
  REFACTOR --> SYNC["4. Bundle Sync\nRun build-extension.js,\npackage-cws.js, build-safari.js"]
  SYNC --> GATE["5. Automated Gate\ndeno test --allow-read\nand deno check"]
  GATE --> SMOKE["6. Browser Smoke\nVerify Chrome and Safari\ncall scenarios"]
```

### Repository Test Conventions
1. **Dependency Injection over Browser Globals**: Follow the pattern in [`tests/avatar-media-bridge.test.js`](./tests/avatar-media-bridge.test.js), [`tests/avatar-audio-pipeline.test.js`](./tests/avatar-audio-pipeline.test.js), and [`tests/webext-api.test.js`](./tests/webext-api.test.js)—inject fake `MediaDevices`, `AudioContext`, `Document`, `WebGL2RenderingContext`, `storage`, and `tabs` objects so every browser lifecycle race runs deterministically in Deno.
2. **Contract Tests for Static Artifacts**: Follow [`tests/extension-package.test.js`](./tests/extension-package.test.js), [`tests/cws-package.test.js`](./tests/cws-package.test.js), [`tests/safari-extension.test.js`](./tests/safari-extension.test.js), [`tests/accessibility.test.js`](./tests/accessibility.test.js), and [`tests/shader-contract.test.js`](./tests/shader-contract.test.js) to enforce HTML/ARIA contracts, MV3 manifest rules, and SHA-256 package integrity.
3. **Conscious Contract Updates**: Where a finding intentionally changes an existing behavior currently asserted by a test (notably `tests/avatar-media-bridge.test.js:54-76` where `enabled: false` currently allows virtual device interception, and `tests/extension-package.test.js:26-27` where `matches` currently omits localhost), update the existing test in the **Red** step with explicit rationale.
4. **Definition of Done per Phase**:
   - New tests fail on the unmodified code (**Red** observed).
   - Minimal implementation passes all new and existing tests (**Green**).
   - `scripts/build-extension.js` (and packaging scripts in Phase 8) re-run so `extension/page-bridge.js` and `extension/lib/*` never drift from `src/`.
   - `deno test --allow-read` passes with **0 failures** and `deno check` passes with **0 errors**.

---

## 3. Master Findings Traceability Matrix

| ID | Source & Severity | Summary | TDD Phase | Target Test File(s) |
| --- | --- | --- | --- | --- |
| `CAM-1` | Camera #1 (Critical) | Off-screen `1×1` `hiddenHost` (`left: -9999px`) causes decode throttling & SPA DOM orphaning (`!hiddenHost.isConnected`) | Phase 4 | `tests/avatar-media-bridge.test.js` |
| `CAM-2` | Camera #2 (Critical) | Incomplete `originalVideoConstraint` sanitization (`sourceId`/`groupId`/`advanced`/`mandatory`/`optional`), no `DEFAULT_VIDEO_CONSTRAINTS` fallback, silent `catch {}`, `camera-capture.js` omitted from `PAGE_BRIDGE_GRAPH` | Phase 2 | `tests/avatar-media-bridge.test.js` |
| `CAM-3` | Camera #3 (Critical) | Async `SETTINGS_REQUEST` race at `document_start` (`camera.enabled: false` default) & user-gesture loss on delayed `syncCamera()` | Phase 1, Phase 4 | `tests/content-script.test.js`, `tests/avatar-media-bridge.test.js` |
| `CAM-4` | Camera #4 (Critical) | Popup preview uses detached `<video>`, binds `null` in `onStateChange` before first decoded frame (`250ms` poll), `Test Camera` mutates persisted `camera.enabled` | Phase 7 | `tests/popup-controller.test.js`, `tests/camera-capture.test.js` |
| `CAM-5` | Camera #5 (High) | Concurrent `VideoSession`s open duplicate physical cameras; hardware track `"ended"` / `"mute"` / `"unmute"` unhandled | Phase 4 | `tests/avatar-media-bridge.test.js` |
| `CAM-6` | Camera #6 (High) | `createVideoSession` blocks `getUserMedia()` on `syncCamera()` (`videoEl.play()` hang), omits `getVideoTracks().length > 0`, ignores `readyState >= 2 && videoWidth > 0` | Phase 4 | `tests/avatar-media-bridge.test.js` |
| `CAM-7` | Camera #7 (High) | Uncaught `uploadCameraTexture` (`texImage2D`/`generateMipmap`) permanently stops `tickRaf` because `renderFrame()` runs before `requestAnimationFrame` | Phase 5 | `tests/avatar-engine.test.js` |
| `CAM-8` | Camera #8 (Medium) | Rapid `camera.enabled` `true -> false -> true` toggle race while `hardwareCamPending === true` strands camera OFF | Phase 4 | `tests/avatar-media-bridge.test.js` |
| `CAM-9` | Camera #9 (Medium) | Missing `lastCameraError` in `AvatarBridgeStatus`/popup and no physical camera `deviceId` selector | Phase 4, Phase 6 | `tests/avatar-settings.test.js`, `tests/avatar-media-bridge.test.js`, `tests/extension-package.test.js` |
| `SND-1` | Sound #1 (Critical) | Gesture-blocked / Safari `"interrupted"` `AudioContext` returns all-zero buffers as live (`u_audioActive = 1.0`, trapping Voice Orb at `0.24` standby); missing `statechange` & gesture unlock; dead-end `analyser` leaf | Phase 3 | `tests/avatar-audio-pipeline.test.js` |
| `SND-2` | Sound #2 (Critical) | `shouldInterceptAudio()` ignores `"virtual-device"`; `MediaStreamAudioDestinationNode` breaks WebRTC AEC & adds ~6ms lookahead in `"passthrough"`; no `syncAudio()` for video-only/late toggle; cross-iframe isolation | Phase 2, Phase 3 | `tests/avatar-media-bridge.test.js`, `tests/avatar-audio-pipeline.test.js` |
| `SND-3` | Sound #3 (Critical) | Incomplete virtual-mic constraint sanitization (`groupId`/`sourceId`/`advanced`/`mandatory`/`optional`), no `{ audio: true }` fallback, missing `getAudioTracks().length > 0`, `micStream` leak on `pipelineFactory` throw, split `{ audio, video }` prompts | Phase 2 | `tests/avatar-media-bridge.test.js` |
| `SND-4` | Sound #4 (Critical) | Last-writer-wins `primaryAudioPipeline` hijacking; `outTrack.clone()` teardown kills cloned call track (`MediaStreamTrack.prototype.stop.call` leaks); missing `"ended"` listener/failover; call-app `outTrack.enabled === false` mute blindness | Phase 3 | `tests/avatar-audio-pipeline.test.js`, `tests/avatar-media-bridge.test.js` |
| `SND-5` | Sound #5 (High) | Popup `Test Mic` fails on first-time permission prompt, bypasses `avatar-audio-pipeline.js` (`Mute`/`Studio` ignored), gives no hint when `audio.reactive` is unchecked | Phase 7 | `tests/popup-controller.test.js` |
| `SND-6` | Sound #6 (High) | Async `SETTINGS_REQUEST` race at `document_start` intercepts early `getUserMedia({ audio: true })` with defaults (briefly unmuted on `mode: "mute"`, never unwraps on `enabled: false`) | Phase 1, Phase 2 | `tests/content-script.test.js`, `tests/avatar-media-bridge.test.js` |
| `SND-7` | Sound #7 (High) | `avatar-engine.js` & `index.html` slow `analyzer.update()` by `4.5×` under `reducedMotion`, sample/upload live mic when `audio.reactive === false`, skip `analyzer.reset()` on `null`, halt `tickRaf` on throw, drop to 1 Hz in background tabs | Phase 5 | `tests/avatar-engine.test.js`, `tests/shader-contract.test.js` |
| `SND-8` | Sound #8 (Medium) | Inaccurate `audioReactiveRunning`, missing `audioContextState` & `lastAudioError` in `AvatarBridgeStatus`, no popup mic selector or live level meter | Phase 6 | `tests/avatar-media-bridge.test.js`, `tests/avatar-settings.test.js`, `tests/extension-package.test.js` |
| `SND-9` | Sound #9 (Medium) | `PAGE_BRIDGE_GRAPH` bundles 412-line `src/audio-capture.js` solely for 4-field `ANALYSER_CONFIG`; `smoothingTimeConstant` drift (`0.72` vs `0.76`); `attachStream()` leaks `nextStream`/`ctx` on throw | Phase 0 | `tests/audio-capture.test.js`, `tests/avatar-audio-pipeline.test.js`, `tests/extension-package.test.js` |
| `CTL-1` | Controls #1 (Critical) | Unthrottled slider `"input"` floods `chrome.storage.sync` (`MAX_WRITE_OPERATIONS_PER_MINUTE = 120`), causing split-brain `storage.local` fallback shadowed by stale `storage.sync` reads & async UI rubber-banding | Phase 1 | `tests/webext-api.test.js`, `tests/popup-controller.test.js` |
| `CTL-2` | Controls #2 (Critical) | Transient popup breaks `Import JSON` (file picker closes popup) and `Test Mic`/`Test Camera` (permission prompt closes popup / `NotAllowedError`); `Test Camera` leaks global `camera.enabled = true` | Phase 7 | `tests/popup-controller.test.js`, `tests/extension-package.test.js` |
| `CTL-3` | Controls #3 (Critical) | `queryActiveTabStatus()` masks `tabs.sendMessage()` failure as `"Bridge ready"`; `content-script.js` returns stale synchronous `latestStatus`; `all_frames: true` subframe race; `popup.js` never refreshes status or subscribes to `storage.onChanged` | Phase 6 | `tests/webext-api.test.js`, `tests/content-script.test.js`, `tests/popup-controller.test.js` |
| `CTL-4` | Controls #4 (Critical) | Mid-call `Avatar Off` leaves active sessions running & keeps advertising/intercepting virtual devices; `Virtual Device Only` intercepts default mics; `Mute (Standby)` privacy hazard when `audioSessions` empty; audio-only calls risk suspended `AudioContext` | Phase 2, Phase 3, Phase 6 | `tests/avatar-media-bridge.test.js`, `tests/avatar-audio-pipeline.test.js` |
| `CTL-5` | Controls #5 (High) | `Gain` mislabeled under `Outgoing Audio`; `Test Mic` ignores `Mic Mode`/`audio.reactive`; preview orbit/zoom unlabeled as local-only; mid-call `fps` upscale capped by initial `captureStream(settings.fps)` | Phase 5, Phase 7 | `tests/avatar-engine.test.js`, `tests/extension-package.test.js`, `tests/popup-controller.test.js` |
| `CTL-6` | Controls #6 (High) | Unauthenticated `window.postMessage` (`source: "shader-avatar-extension"`) allows call-page scripts to spoof `SETTINGS_UPDATE` | Phase 1 | `tests/content-script.test.js`, `tests/extension-package.test.js` |
| `CTL-7` | Controls #7 (High) | 60ms fallback `<script>` injection triggers Chrome `web_accessible_resources`/CSP errors on slow SPAs; `manifest.json` omits `http://localhost/*` & `http://127.0.0.1/*` | Phase 1, Phase 8 | `tests/content-script.test.js`, `tests/extension-package.test.js`, `tests/safari-extension.test.js` |
| `CTL-8` | Controls #8 (Medium) | Popup scroll hides `#preview-canvas` & `#popup-error`; `Export JSON` revokes Blob URL synchronously (WebKit race) | Phase 7 | `tests/extension-package.test.js`, `tests/popup-controller.test.js` |
| `CTL-9` | Controls #9 (Medium) | Canvas `pointercancel`/`lostpointercapture` missing, unguarded `releasePointerCapture`, missing `touch-action: none`, `R` hijacks `Cmd+R`/`Ctrl+R`; `prefers-reduced-motion` overrides saved `false`; `Reset Defaults` lacks confirmation/only resets `"voice"`/leaks `cameraCapture`; deprecated `"unload"` & uncleaned `250ms` interval | Phase 7 | `tests/popup-controller.test.js`, `tests/extension-package.test.js` |
| `CTL-10` | Controls #10 (Medium) | `step="0.05"` readouts & `aria-valuetext` truncated to `.toFixed(1)`; dependent controls not disabled/dimmed; toolbar badge white on `#22d3ee` (~1.8:1 contrast) & always-on; minimal non-interactive `options.html` | Phase 7 | `tests/webext-api.test.js`, `tests/extension-package.test.js`, `tests/popup-controller.test.js` |
| `ARCH-1` | `AVATAR_EXTENSION.md` | Zero-dependency Deno builds, `extension/lib/` parity, CWS MV3 security audit & SHA-256 `dist/cws/` archive | Phase 8 | `tests/extension-package.test.js`, `tests/cws-package.test.js` |
| `ARCH-2` | `SAFARI_EXTENSION.md` | Safari 16.4–17.x fallback + 18+ `world: "MAIN"`, WebKit DOM mounting & `playsinline`/`muted`, `browser.*` adapter, SHA-256 `dist/safari/` & unsigned `xcodebuild` | Phase 1, 3, 4, 8 | `tests/safari-extension.test.js`, `tests/webext-api.test.js` |
| `ARCH-3` | `README.md`, `AVATAR_EXTENSION.md` | WCAG 2.2 AA compliance (`index.html`, `popup.html`, `options.html`) and Privacy-by-Default (`"storage"` only, camera off, blur on, zero telemetry) | All Phases | `tests/accessibility.test.js`, `tests/extension-package.test.js`, `tests/cws-package.test.js` |
| `ARCH-4` | `DISTRIBUTION_PLAN.md` | Tier 1 Installable PWA (`src/avatar-profile.js`, `src/avatar-stream.js`, `?clean=1` / `16:9` Call HD, `scripts/package-dist.js`) & Tier 3 macOS `CMIOExtension` | Phase 9 | `tests/avatar-profile.test.js`, `tests/avatar-stream.test.js`, `tests/dist-package.test.js` |

---

## 4. Detailed Phased TDD Implementation Plan

### Phase 0: Shared Constants Extraction, Bundle Hygiene & Capture Resource Cleanup
**Findings Addressed**: `SND-9`, `ARCH-1`

#### Red — Failing Tests to Write First
1. **[`tests/audio-capture.test.js`](./tests/audio-capture.test.js)**:
   - `"attachStream stops nextStream tracks and closes AudioContext when resume or createMediaStreamSource throws"`: Inject a fake `AudioContextClass` whose `resume()` rejects (or `createMediaStreamSource()` throws) and a `nextStream` with spy `stop()` on tracks; assert `track.stopped === true`, `ctx.closed === true`, and controller state resets to inactive.
2. **[`tests/avatar-audio-pipeline.test.js`](./tests/avatar-audio-pipeline.test.js)**:
   - `"pipeline uses canonical ANALYSER_CONFIG smoothingTimeConstant without drift"`: Assert `analyser.smoothingTimeConstant === ANALYSER_CONFIG.smoothingTimeConstant` (or explicit documented config) and verify `ANALYSER_CONFIG` is imported from `src/audio-analysis.js` (or a tiny dedicated shared constants module) rather than `src/audio-capture.js`.
3. **[`tests/extension-package.test.js`](./tests/extension-package.test.js)**:
   - `"extension/page-bridge.js does not bundle unused createAudioCaptureController from src/audio-capture.js"`: Read `extension/page-bridge.js` and assert it does not contain `createAudioCaptureController` (removing ~400 lines of dead bundle code once `ANALYSER_CONFIG` is extracted).

#### Green — Implementation Changes
- Extract `ANALYSER_CONFIG` into [`src/audio-analysis.js`](./src/audio-analysis.js) (re-exporting from [`src/audio-capture.js`](./src/audio-capture.js) for backward compatibility with `tests/audio-capture.test.js` and [`index.html`](./index.html)).
- Update [`src/avatar-audio-pipeline.js`](./src/avatar-audio-pipeline.js) (`line 10, 87`) to import `ANALYSER_CONFIG` from `./audio-analysis.js` and align `smoothingTimeConstant` (or make any intentional override explicit and tested).
- Update `attachStream()` in [`src/audio-capture.js`](./src/audio-capture.js) (`lines 234-255`) with `try/catch` around `new AudioContextClass()`, `await ctx.resume()`, and `ctx.createMediaStreamSource(nextStream)` to stop `nextStream` tracks and close `ctx` on failure.
- Remove `"src/audio-capture.js"` from `PAGE_BRIDGE_GRAPH` in [`scripts/build-extension.js`](./scripts/build-extension.js) (`line 20`).

#### Refactor & Build Sync
- Run `deno run --allow-read --allow-write scripts/build-extension.js`.

#### Phase Exit Criteria
- `deno test --allow-read tests/audio-capture.test.js tests/avatar-audio-pipeline.test.js tests/extension-package.test.js` passes.

---

### Phase 1: Storage Consistency, Throttled Sync & Authenticated Cross-World Messaging
**Findings Addressed**: `CTL-1`, `CTL-6`, `CTL-7`, `CAM-3` (hydration part), `SND-6` (hydration part), `ARCH-2`

#### Red — Failing Tests to Write First
1. **[`tests/webext-api.test.js`](./tests/webext-api.test.js)**:
   - `"saveStoredAvatarSettings reconciles storage.sync quota failure with storage.local using updatedAt timestamps"`: Mock `storage.sync` returning an older `{ shader: "voice", _updatedAt: 100 }` snapshot after a simulated `MAX_WRITE_OPERATIONS_PER_MINUTE` error forced a newer write `{ shader: "singularity", _updatedAt: 200 }` to `storage.local`. Assert `loadStoredAvatarSettings()` returns `"singularity"` instead of reverting to stale `storage.sync`.
   - `"saveStoredAvatarSettings mirrors writes or tracks timestamp when storage.sync succeeds after local fallback"`: Verify newer `storage.sync` wins over older `storage.local`, and newer `storage.local` wins over older `storage.sync`.
2. **`tests/content-script.test.js` (New test file)**:
   - `"content-script rejects forged MAIN-world SETTINGS_UPDATE messages lacking per-document bridge token"`: Evaluate [`extension/content-script.js`](./extension/content-script.js) and [`src/extension/page-bridge-entry.js`](./src/extension/page-bridge-entry.js) against a mock `window` / `ext` harness; dispatch a raw `window.postMessage({ source: "shader-avatar-extension", type: "SETTINGS_UPDATE", payload: { enabled: false } }, "*")` without the per-document session token/channel; assert `bridge.updateSettings` is **not** called.
   - `"content-script limits 60ms script-tag fallback injection to environments lacking world: MAIN support or exposed web_accessible_resources"`: Simulate a slow Chrome `MAIN` world (>60ms stall) where `manifest.json` has no `web_accessible_resources`; assert `content-script.js` does **not** inject `<script src="chrome-extension://.../page-bridge.js">` unless Safari/fallback conditions hold (while keeping [`tests/safari-extension.test.js`](./tests/safari-extension.test.js) `BRIDGE_PING`/`BRIDGE_PONG` contract passing for Safari 16.4–17.x).
   - `"content-script pushes stored settings on BRIDGE_READY / SETTINGS_REQUEST and reacts to storage.onChanged with timestamp reconciliation"`: Assert `pushStoredSettings()` selects the newest settings across `storage.sync` and `storage.local` (fixing `CAM-3`/`SND-6` hydration mismatch).

#### Green — Implementation Changes
- **[`src/extension/webext-api.js`](./src/extension/webext-api.js)** (`lines 39-95`):
  - Wrap stored settings metadata or compare monotonic `updatedAt` timestamps when reading from `[storage.sync, storage.local]` (reading both areas instead of short-circuiting on the first truthy `storage.sync` entry, returning the freshest valid snapshot).
  - Always write to `storage.local` (fast, quota-generous) alongside `storage.sync` (or persist `_updatedAt` in a lightweight wrapper/key) so fallback writes are never shadowed by stale `storage.sync`.
- **[`extension/content-script.js`](./extension/content-script.js)** & **[`src/extension/page-bridge-entry.js`](./src/extension/page-bridge-entry.js)**:
  - Replicate the freshest-timestamp read in `pushStoredSettings()`.
  - Harden `MAIN` ↔ `ISOLATED` messaging against spoofed `SETTINGS_UPDATE` calls (`CTL-6`): establish a per-document nonce/token passed via a `MessageChannel` (`postMessage(..., [port2])`) or a one-time unguessable token exchanged during `document_start` handshake, and reject `SETTINGS_UPDATE` messages in `page-bridge-entry.js` that do not arrive over the authenticated port/token. *(Note: ensure `tests/extension-package.test.js` boot check still works cleanly.)*
  - Gate `injectFallbackBridgeScript()` (`extension/content-script.js:55-79`) so it only injects `<script src=...>` when `web_accessible_resources` is actually declared or `MAIN` world is unsupported (preventing Chrome `Denying load of chrome-extension://...` console errors on slow SPAs while preserving Safari 16.4–17.x fallback).

#### Refactor & Build Sync
- Run `deno run --allow-read --allow-write scripts/build-extension.js`.

#### Phase Exit Criteria
- `deno test --allow-read tests/webext-api.test.js tests/content-script.test.js tests/safari-extension.test.js tests/extension-package.test.js` passes.

---

### Phase 2: Media Bridge Constraint Sanitization, Mode Gating & Combined `getUserMedia` Resilience
**Findings Addressed**: `CAM-2`, `SND-2` (mode gating), `SND-3`, `SND-6`, `CTL-4` (interception gating & `enumerateDevices`)

#### Red — Failing Tests to Write First
1. **[`tests/avatar-media-bridge.test.js`](./tests/avatar-media-bridge.test.js)**:
   - *Update existing contract at lines 54–76 (`CTL-4`)*: Change expectations so `shouldInterceptVideo` and `shouldInterceptAudio` return `false` when `settings.enabled === false` **even if** `VIRTUAL_CAMERA_ID` or `VIRTUAL_MIC_ID` is requested in constraints.
   - `"enumerateDevices omits virtual camera and mic when settings.enabled === false"`: Assert `enumerateDevices()` returns only physical devices when `enabled === false`, and includes `VIRTUAL_CAMERA_ID` / `VIRTUAL_MIC_ID` when `enabled === true`.
   - `"shouldInterceptAudio respects interceptMode === 'virtual-device'"`: Assert `shouldInterceptAudio({ audio: true }, { ...DEFAULT_AVATAR_SETTINGS, interceptMode: "virtual-device", audio: { ...DEFAULT_AVATAR_SETTINGS.audio, reactive: true } })` returns `false`, and returns `true` only when `VIRTUAL_MIC_ID` is explicitly targeted (`SND-2`, `CTL-4`).
   - `"extractRequestedDeviceId and stripVirtualDeviceId handle groupId, sourceId, advanced, mandatory, and optional constraints"`: Test `{ groupId: { exact: "shader-avatar-group" } }`, `{ sourceId: VIRTUAL_CAMERA_ID }`, `{ advanced: [{ deviceId: VIRTUAL_MIC_ID }] }`, `{ mandatory: { sourceId: VIRTUAL_CAMERA_ID, minWidth: 1280 } }`, and `{ optional: [{ sourceId: VIRTUAL_MIC_ID }] }` (`CAM-2`, `SND-3`).
   - `"getUserMedia falls back to DEFAULT_VIDEO_CONSTRAINTS / { audio: true } on OverconstrainedError without swallowing errors"`: Mock `rawGetUserMedia` throwing `OverconstrainedError` on tight constraints and succeeding on fallback; assert fallback succeeds and non-recoverable errors populate `getStatus().lastCameraError` / `getStatus().lastAudioError`.
   - `"createAudioSession stops micStream tracks when getAudioTracks is empty or pipelineFactory throws"`: Inject throwing `pipelineFactory` or empty-track stream; assert `micStream` tracks are stopped (`stopped === true`) and zero leaked mics remain (`SND-3`).
   - `"getUserMedia preserves combined { audio, video } acquisition when physical cam and mic are both enabled rather than splitting prompts"`: Verify `rawGetUserMedia` call count and cleanup when combined stream acquisition succeeds or partially fails (`SND-3`).
   - `"updateSettings tears down or un-intercepts active sessions when enabled becomes false"`: Start a session with `enabled: true`, call `updateSettings({ enabled: false })`, and verify active pipelines/cameras stop cleanly and status reflects disabled state (`SND-6`, `CTL-4`).

#### Green — Implementation Changes
- **[`src/avatar-media-bridge.js`](./src/avatar-media-bridge.js)**:
  - Fix `shouldInterceptVideo` & `shouldInterceptAudio` (`lines 130-152`): return `false` immediately if `!settings.enabled`; in `shouldInterceptAudio`, enforce `settings.interceptMode === "virtual-device"` unless `VIRTUAL_MIC_ID` is requested.
  - Fix `enumerateDevices` (`lines 553-589`): only inject `VIRTUAL_CAMERA_ID` / `VIRTUAL_MIC_ID` when `settings.enabled === true`.
  - Expand `extractRequestedDeviceId` & `stripVirtualDeviceId` (`lines 84-121`) recursively/uniformly across `deviceId`, `groupId` (`"shader-avatar-group"`), `sourceId`, `advanced`, `mandatory`, and `optional`.
  - Add safe constraint fallback (`DEFAULT_VIDEO_CONSTRAINTS` from `src/camera-capture.js` or shared helper, and `{ audio: true }`) on `OverconstrainedError` / `NotFoundError`, validate `getAudioTracks().length > 0` and `getVideoTracks().length > 0`, and wrap `pipelineFactory(...)` in `try/catch` to stop `micStream` on failure.
  - Where both audio and camera are requested on initial `getUserMedia({ audio, video })`, acquire together when appropriate so back-to-back permission prompts do not expire user activation.
  - Record `lastCameraError` and `lastAudioError` instead of silent `catch {}`.

#### Refactor & Build Sync
- Run `deno run --allow-read --allow-write scripts/build-extension.js`.

#### Phase Exit Criteria
- `deno test --allow-read tests/avatar-media-bridge.test.js` passes.

---

### Phase 3: Audio Pipeline Lifecycle, WebRTC AEC Preservation & Mute Safety
**Findings Addressed**: `SND-1`, `SND-2` (AEC + `syncAudio` + cross-frame), `SND-4`, `CTL-4` (`Mute (Standby)` privacy & audio-only `AudioContext`)

#### Red — Failing Tests to Write First
1. **[`tests/avatar-audio-pipeline.test.js`](./tests/avatar-audio-pipeline.test.js)**:
   - `"readSamples returns null when audioCtx.state is suspended or interrupted instead of emitting zero buffers as active"`: Start with `audioCtx.state = "suspended"`, then `"interrupted"`; assert `readSamples()` returns `null` so `u_audioActive` stays `0.0` (avoiding Voice Orb `0.24` standby trap) (`SND-1`).
   - `"registers statechange listener and one-shot pointerdown/keydown gesture unlock to recover suspended/interrupted AudioContext"`: Simulate `statechange` to `"interrupted"` followed by a `pointerdown` event; assert `audioCtx.resume()` is invoked and listeners clean up on `dispose()` (`SND-1`).
   - `"passthrough mode preserves native mic track for WebRTC AEC while tapping a cloned track into AnalyserNode"`: Create pipeline with `mode: "passthrough"`; assert `pipeline.outputStream.getAudioTracks()[0]` is the native `inputTrack` (not `MediaStreamAudioDestinationNode`), `BiquadFilterNode`/`DynamicsCompressorNode` are bypassed for outgoing audio, and stopping the cloned analysis track leaves the native call track intact (`SND-2`).
   - `"readSamples returns null / zeroed samples when outTrack.enabled === false (call-app mute button)"`: Set `outTrack.enabled = false` (simulating Google Meet / Zoom UI mute); assert `readSamples()` suppresses reactivity (`null` or muted) so the avatar stops animating while muted (`SND-4`).
   - `"hardware input track ended listener triggers pipeline disposal and cleans up listeners"`: Fire `"ended"` on `inputTrack`; assert `pipeline.isDisposed() === true` and `AudioContext` closes (`SND-4`).
   - `"handles track cloning (clone -> stop original) without killing live cloned call audio"`: Simulate `const cloned = outTrack.clone(); outTrack.stop();`; assert the pipeline stays alive while `cloned` is active and disposes only when all active output clones stop (`SND-4`).
2. **[`tests/avatar-media-bridge.test.js`](./tests/avatar-media-bridge.test.js)**:
   - `"primaryAudioPipeline fails over to next live session when temporary mic probe disposes or hardware track ends"`: Open main call audio session, open & stop a temporary mic probe (or fire `"ended"` on one track); assert `primaryAudioPipeline` remains bound to / fails over to the live call session (`SND-4`).
   - `"Mute (Standby) surfaces privacy warning or enforces mute when audioSessions is empty; syncAudio acquires/activates reactive audio when enabled mid-call"` (`SND-2`, `CTL-4`).

#### Green — Implementation Changes
- **[`src/avatar-audio-pipeline.js`](./src/avatar-audio-pipeline.js)**:
  - Attach `audioCtx.addEventListener("statechange", ...)` and one-shot document/window `pointerdown`/`keydown` gesture listeners to recover `"suspended"` and Safari `"interrupted"` states cleanly; remove listeners in `dispose()`.
  - Return `null` from `readSamples()` whenever `audioCtx.state !== "running"`, `inputTrack.readyState === "ended"`, `inputTrack.muted`, or `outTrack.enabled === false` (call-app UI mute).
  - In `"passthrough"` mode, return the native `inputTrack` directly so browser WebRTC hardware/software AEC remains intact with zero compressor lookahead latency, while routing `inputTrack.clone()` into the `AnalyserNode` (and connecting a silent sink gain node `gain = 0` -> `audioCtx.destination` where needed so WebKit pulls the graph without echoing audio to speakers). Route through `BiquadFilterNode -> DynamicsCompressorNode -> GainNode -> MediaStreamAudioDestinationNode` for `"studio"` and silence/disable outgoing track for `"mute"`.
  - Listen for `"ended"` on `inputTrack` to auto-dispose; manage reference-counted `clone()` tracking so `const c = track.clone(); track.stop();` keeps the pipeline running until `c.stop()` is called.
- **[`src/avatar-media-bridge.js`](./src/avatar-media-bridge.js)**:
  - Replace last-writer-wins `primaryAudioPipeline = pipeline` with a prioritized/ref-counted session list that fails over when a probe closes or a track ends.
  - Add `syncAudio()` / status warning when `Mute (Standby)` is selected with `audioSessions.size === 0` or when `audio.reactive` is toggled on mid-call after a video-only `getUserMedia`.
  - Add cross-frame audio/status coordination where feasible (or document/warn when `all_frames: true` splits audio/video iframes, using `BroadcastChannel` or `content-script` relay if same-origin/same-tab).

#### Refactor & Build Sync
- Run `deno run --allow-read --allow-write scripts/build-extension.js`.

#### Phase Exit Criteria
- `deno test --allow-read tests/avatar-audio-pipeline.test.js tests/avatar-media-bridge.test.js` passes.

---

### Phase 4: Camera Capture Lifecycle, Viewport-Safe DOM Mounting & Concurrency Hardening
**Findings Addressed**: `CAM-1`, `CAM-3` (delayed gesture error surfacing), `CAM-5`, `CAM-6`, `CAM-8`, `CAM-9` (bridge part), `ARCH-2` (WebKit mounting & `playsinline`)

#### Red — Failing Tests to Write First
1. **[`tests/avatar-media-bridge.test.js`](./tests/avatar-media-bridge.test.js)**:
   - `"mountHiddenElement places hiddenHost within viewport bounds and re-attaches when disconnected by SPA hydration"`: Inspect `hiddenHost.style` (`left: "0px"`, `top: "0px"`, `width >= 2px`, `height >= 2px`, `opacity: "0.001"`, `pointerEvents: "none"`, `zIndex: "-1"`)—never `left: "-9999px"`. Simulate SPA clearing `document.body` (`hiddenHost.isConnected = false`) and call `mountHiddenElement()` again; assert a connected host is created/re-attached (`CAM-1`).
   - `"concurrent VideoSessions share one physical camera stream and release it only when last session stops"`: Start two `VideoSession`s with `camera.enabled: true`; assert `rawGetUserMedia` is called **once** for the physical camera, stopping session 1 keeps the camera alive for session 2, and stopping session 2 stops the hardware track (`CAM-5`).
   - `"hardware camera track ended event resets stream and allows re-acquisition"`: Fire `"ended"` on the hardware video track; assert `getStatus().cameraLayerRunning === false` and toggling/re-syncing acquires a fresh camera stream (`CAM-5`).
   - `"createVideoSession does not block getUserMedia resolution on slow videoEl.play() and gates engine camera binding on frame readiness (readyState >= 2 && videoWidth > 0)"`: Inject a `videoEl` whose `play()` stays pending for 50ms+; assert `getUserMedia()` returns the avatar `MediaStream` immediately without hanging, and `engine.setCameraVideo` only receives a ready frame or gates safely (`CAM-6`).
   - `"rapid camera.enabled true -> false -> true toggle while hardwareCamPending is true performs follow-up sync instead of stranding camera OFF"`: Hold `rawGetUserMedia` pending while toggling `true -> false -> true`, then resolve; assert the camera ends up **running** (`cameraLayerRunning === true`) (`CAM-8`).
   - `"respects settings.camera.deviceId when non-empty and exposes lastCameraError when delayed syncCamera fails due to missing user gesture"` (`CAM-3`, `CAM-9`).

#### Green — Implementation Changes
- **[`src/avatar-media-bridge.js`](./src/avatar-media-bridge.js)**:
  - Update `mountHiddenElement()` (`lines 243-272`): keep `hiddenHost` in-viewport (`position: fixed; left: 0; top: 0; width: 2px; height: 2px; opacity: 0.001; pointer-events: none; z-index: -1; aria-hidden: true`), and check `hiddenHost.isConnected` before reusing it. Ensure `playsinline` and `muted` attributes are set (`ARCH-2`).
  - Share a single physical camera acquisition controller/stream across concurrent `VideoSession`s, attach `"ended"` / `"mute"` / `"unmute"` listeners on the hardware video track, and validate `camStream.getVideoTracks().length > 0`.
  - Decouple `getUserMedia()` return from `syncCamera()` warm-up/play stalls so the call app receives the avatar stream immediately while `syncCamera()` completes and binds frames once decoded (`readyState >= 2 && videoWidth > 0`).
  - Add a `cameraSyncDirty` / pending-desired-state re-sync loop in `syncCamera()` so `true -> false -> true` mid-flight never strands the camera off (`CAM-8`).
  - Honor `settings.camera.deviceId` when configured and record `lastCameraError` (including `NotAllowedError` / gesture-required hints) in `AvatarBridgeStatus`.

#### Refactor & Build Sync
- Run `deno run --allow-read --allow-write scripts/build-extension.js`.

#### Phase Exit Criteria
- `deno test --allow-read tests/avatar-media-bridge.test.js` passes.

---

### Phase 5: `AvatarEngine` Render-Loop Resilience, Audio DSP Timing & Dynamic FPS
**Findings Addressed**: `CAM-7`, `SND-7`, `CTL-5` (dynamic FPS cap)

#### Red — Failing Tests to Write First
1. **`tests/avatar-engine.test.js` (New test file)**:
   - `"tickRaf continues scheduling requestAnimationFrame even if uploadCameraTexture or uploadAudioTexture throws"`: Inject a WebGL2 mock whose `texImage2D` throws once during `renderFrame`; assert `requestAnimationFrame` is still called for the next frame and `renderLoop` does not permanently halt (`CAM-7`, `SND-7`).
   - `"reducedMotion scales visual simulation dt (0.22x) without slowing audio analyzer.update(rawDt)"`: Run a frame with `reducedMotion: true`; assert `analyzer.update` receives `rawDt`, while shader `u_time` advances at `0.22 * rawDt` (`SND-7`).
   - `"when settings.audio.reactive === false, engine skips audioReader() and uploadAudioTexture and resets analyzer"`: Assert `audioReader` is not polled and `analyzer.reset()` runs when reactive transitions off or `audioReader()` returns `null` (`SND-7`).
   - `"mid-call fps increase updates captureStream track constraints or frame pacing without remaining permanently capped at initial fps"`: Start at `fps: 24`, call `setSettings({ fps: 60 })`, and verify track `applyConstraints({ frameRate: 60 })` or `requestFrame()` pacing handles upscaling (`CTL-5`).
2. **[`tests/shader-contract.test.js`](./tests/shader-contract.test.js)**:
   - `"index.html passes rawDt (not reduced-motion-scaled dt) to analyzer.update()"`: Assert [`index.html`](./index.html) (`lines 2613-2633`) matches `src/avatar-engine.js` DSP timing so standalone and extension audio responsiveness stay identical (`SND-7`).

#### Green — Implementation Changes
- **[`src/avatar-engine.js`](./src/avatar-engine.js)**:
  - Move `rafId = requestAnimationFrame(tickRaf)` safely or wrap `renderFrame(now)` + `uploadCameraTexture` + `uploadAudioTexture` + `audioReader()` in `try/catch` (`lines 359-411, 544-556`) so transient GPU/video/audio errors never kill the render loop.
  - Pass `rawDt` to `analyzer.update(..., rawDt)` (`line 373`) while keeping `dt = rawDt * motionScale` strictly for shader visual time (`u_time`).
  - Gate `audioReader()` and `uploadAudioTexture()` on `settings.audio.reactive`, and call `analyzer.reset()` whenever `samples === null` or `audio.reactive === false`.
  - Support dynamic FPS upscaling (`captureStream(0)` + manual `track.requestFrame()` pacing or `track.applyConstraints({ frameRate })` / stream capture reconfiguration when `fps` increases).
- **[`index.html`](./index.html)** (`lines 2613-2633`):
  - Pass `rawDt` instead of `reducedMotion`-scaled `dt` to `analyzer.update()`.

#### Refactor & Build Sync
- Run `deno run --allow-read --allow-write scripts/build-extension.js`.

#### Phase Exit Criteria
- `deno test --allow-read tests/avatar-engine.test.js tests/shader-contract.test.js` passes.

---

### Phase 6: Settings Schema Extensions, Accurate Tab Status & Cross-Frame Sync
**Findings Addressed**: `CAM-9`, `SND-8`, `CTL-3`, `CTL-4` (status/observability), `CTL-10` (badge)

#### Red — Failing Tests to Write First
1. **[`tests/avatar-settings.test.js`](./tests/avatar-settings.test.js)**:
   - `"DEFAULT_AVATAR_SETTINGS and sanitizeAvatarSettings preserve optional camera.deviceId and audio.deviceId strings"`: Verify default `""`, valid sanitization, and JSON round-trip export/import (`CAM-9`, `SND-8`).
2. **[`tests/webext-api.test.js`](./tests/webext-api.test.js)**:
   - `"queryActiveTabStatus distinguishes uninjected tabs (injected: false) from idle injected tabs (injected: true, status)"`: Mock `tabs.sendMessage` rejecting with `"Could not establish connection. Receiving end does not exist."`; assert `queryActiveTabStatus()` returns `{ injected: false, available: false, reason: "not-injected", status: null }` rather than `{ available: true, status: null }` (`CTL-3`).
   - `"queryActiveTabStatus aggregates multi-frame responses when webNavigation or frame queries detect an active call frame"`: Verify an inactive subframe does not mask a frame with `activeVideoSessions > 0` (`CTL-3`).
   - `"updateExtensionBadge sets dark text color (#0b0d12) on #22d3ee background for WCAG AA contrast"`: Assert `setBadgeTextColor({ color: "#0b0d12" })` is invoked when `setBadgeTextColor` exists (`CTL-10`).
3. **[`tests/content-script.test.js`](./tests/content-script.test.js)**:
   - `"GET_TAB_STATUS awaits a fresh STATUS_UPDATE from MAIN world (with short timeout fallback) instead of returning stale synchronous latestStatus"`: Return `true` for async `sendResponse`, post `STATUS_UPDATE` from page bridge, and assert `sendResponse` receives fresh status (`CTL-3`).
4. **[`tests/avatar-media-bridge.test.js`](./tests/avatar-media-bridge.test.js)**:
   - `"getStatus exposes audioContextState, lastAudioError, lastCameraError, and accurate audioReactiveRunning (false when suspended/muted/reactive=false)"` (`CAM-9`, `SND-8`).

#### Green — Implementation Changes
- **[`src/avatar-settings.js`](./src/avatar-settings.js)**: Add `camera.deviceId: ""` and `audio.deviceId: ""` with string sanitization.
- **[`src/avatar-media-bridge.js`](./src/avatar-media-bridge.js)**: Expand `AvatarBridgeStatus` (`lines 51-59`) with `audioContextState`, `lastAudioError`, `lastCameraError`, and compute `audioReactiveRunning` accurately (`Boolean(primaryAudioPipeline && !primaryAudioPipeline.isDisposed() && audioCtx.state === "running" && settings.audio.reactive && mode !== "mute")`).
- **[`src/extension/webext-api.js`](./src/extension/webext-api.js)**:
  - Fix `queryActiveTabStatus()` (`lines 175-191`) to return `{ available: false, injected: false, status: null }` on `tabs.sendMessage` rejection, and prefer active call frames when multiple frames respond.
  - Call `api.action.setBadgeTextColor({ color: "#0b0d12" })` inside `updateExtensionBadge()` (`lines 137-140`).
- **[`extension/content-script.js`](./extension/content-script.js)** (`lines 106-113`): Handle `GET_TAB_STATUS` asynchronously (`return true`) awaiting a fresh `STATUS_UPDATE` (with ~150ms fallback to `latestStatus`).

#### Refactor & Build Sync
- Run `deno run --allow-read --allow-write scripts/build-extension.js`.

#### Phase Exit Criteria
- `deno test --allow-read tests/avatar-settings.test.js tests/webext-api.test.js tests/content-script.test.js tests/avatar-media-bridge.test.js` passes.

---

### Phase 7: Popup & Options UX, Lifecycle Polish & Preview Parity
**Findings Addressed**: `CAM-4`, `CAM-9`, `SND-5`, `SND-8`, `CTL-1` (`applyPatch` & debounce), `CTL-2`, `CTL-3` (live refresh & external sync), `CTL-5` (labels/preview), `CTL-8`, `CTL-9`, `CTL-10`

#### Red — Failing Tests to Write First
1. **`tests/popup-controller.test.js` (New test file)**:
   - `"slider input updates local settings, engine, and UI immediately while trailing-debouncing storage writes and flushing on change/pagehide"`: Simulate 80 rapid `"input"` events on `#voice-fluid`; assert `engine.setSettings` updates 80 times synchronously with zero rubber-banding, while `saveStoredAvatarSettings` runs once after debounce (and flushes on `"change"` / `"pagehide"`) (`CTL-1`).
   - `"Test Camera does not mutate persisted settings.camera.enabled and binds video via loadeddata/playing without waiting for 250ms poll"`: Click `#test-cam-btn`; assert `saveStoredAvatarSettings` is not patched with `camera.enabled: true`, and firing `loadeddata`/`playing` binds the frame immediately (`CAM-4`, `CTL-2`).
   - `"Test Mic routes through createAvatarAudioPipeline (respecting Mute/Studio) and shows hint when audio.reactive is false; NotAllowedError offers options-tab permission action"`: (`SND-5`, `CTL-2`).
   - `"Import JSON delegates to options page when running inside action popup; Export JSON defers URL.revokeObjectURL via setTimeout"` (`CTL-2`, `CTL-8`).
   - `"canvas handles pointercancel, lostpointercapture, guarded releasePointerCapture, and ignores Cmd+R / Ctrl+R on R key"` (`CTL-9`).
   - `"init respects explicitly persisted reducedMotion: false even when prefers-reduced-motion matches; Reset Defaults resets all shaders, stops cameraCapture, and cleans up on pagehide"` (`CTL-9`).
   - `"syncUI formats step=0.05 sliders to .toFixed(2), refreshes tab status after applyPatch, subscribes to storage.onChanged, and updates dependent control disabled/hint states"` (`CTL-3`, `CTL-10`).
2. **[`tests/extension-package.test.js`](./tests/extension-package.test.js)**:
   - `"popup.html and popup.css provide sticky preview/error visibility, touch-action: none on canvas, Shader/Visual Gain clarity, device pickers, level meter, and options.html permission setup"` (`CAM-9`, `SND-8`, `CTL-5`, `CTL-8`, `CTL-9`, `CTL-10`).

#### Green — Implementation Changes
- **[`extension/popup.html`](./extension/popup.html)** & **[`extension/popup.css`](./extension/popup.css)**:
  - Keep `.preview-section` / `#popup-error` sticky (or auto-scroll `#popup-error` into view), add `touch-action: none` on `#preview-canvas`, label viewport drag/zoom as preview-only, rename `Gain` to `Shader Gain` (or `Visual Reactivity Gain`), add `#cam-device` / `#audio-device` pickers, a compact audio level meter, and clear status/warning containers for uninjected tabs or `Mute (Standby)` when no audio session is attached.
- **[`extension/popup.js`](./extension/popup.js)**:
  - Update `settings`, `engine.setSettings(settings)`, and `syncUI()` optimistically on `"input"`, trailing-debounce `saveStoredAvatarSettings` (`250ms`), and flush on `"change"` and `"pagehide"`.
  - Decouple `#test-cam-btn` from persisted `settings.camera.enabled`; mount/listen for `loadeddata`/`playing` instead of polling `250ms`; wire `#test-mic-btn` through `settings.audio.mode` (or `createAvatarAudioPipeline`); redirect popup `Import JSON` & `NotAllowedError` permission onboarding to `options.html` in a full tab.
  - Fix `pointercancel`/`lostpointercapture`, `hasPointerCapture` guard, `!e.metaKey && !e.ctrlKey && !e.altKey` on `R`, `prefers-reduced-motion` default-only behavior, `Reset Defaults` confirmation + `cameraCapture.stop()` + all-shader reset, `"pagehide"` cleanup (clearing timers), `.toFixed(2)` for `step="0.05"` sliders, `subscribeAvatarSettingsChanges()`, live `refreshTabStatus()`, and deferred `URL.revokeObjectURL`.
- **[`extension/options.html`](./extension/options.html)** & **[`extension/options.js`](./extension/options.js)**:
  - Add interactive **Grant Microphone & Camera Permissions** test/onboarding controls (which work reliably in a full tab), interactive profile controls / live status diagnostics, and deferred `URL.revokeObjectURL`.

#### Refactor & Build Sync
- Run `deno run --allow-read --allow-write scripts/build-extension.js`.

#### Phase Exit Criteria
- `deno test --allow-read tests/popup-controller.test.js tests/extension-package.test.js tests/accessibility.test.js` passes.

---

### Phase 8: Manifest Coverage (`localhost`), Cross-Browser Packaging & Release Audits
**Findings Addressed**: `CTL-7` (`localhost` matches), `ARCH-1`, `ARCH-2`, `ARCH-3`

#### Red — Failing Tests to Write First
1. **[`tests/extension-package.test.js`](./tests/extension-package.test.js)** & **[`tests/safari-extension.test.js`](./tests/safari-extension.test.js)**:
   - Update match-pattern assertion (`tests/extension-package.test.js:26-27` and `tests/safari-extension.test.js:30`) if `http://localhost/*` and `http://127.0.0.1/*` are added to `manifest.json` `content_scripts.matches` (and `createSafariManifest` `web_accessible_resources.matches`) so local `index.html` / WebRTC dev harnesses are covered.
   - Verify `tests/cws-package.test.js` and `tests/safari-extension.test.js` SHA-256 release manifests remain valid after all source changes.

#### Green — Implementation Changes
- Update [`extension/manifest.json`](./extension/manifest.json) (`lines 42, 53`) and [`scripts/build-safari.js`](./scripts/build-safari.js) if enabling `http://localhost/*` and `http://127.0.0.1/*`.
- Run [`scripts/build-extension.js`](./scripts/build-extension.js), [`scripts/package-cws.js`](./scripts/package-cws.js), and [`scripts/build-safari.js`](./scripts/build-safari.js) to regenerate all distribution artifacts and SHA-256 manifests.

#### Phase Exit Criteria
- Full `deno test --allow-read`, `deno check`, CWS MV3 security audit, and unsigned `xcodebuild` pass.

---

### Phase 9 (Follow-On Roadmap): Tier 1 PWA & Tier 3 Desktop Distribution
**Findings Addressed**: `ARCH-4` ([DISTRIBUTION_PLAN.md](./DISTRIBUTION_PLAN.md))

Once Phases 0–8 stabilize the core engine and extension, execute the remaining `DISTRIBUTION_PLAN.md` roadmap via TDD:
1. **`tests/avatar-profile.test.js` -> `src/avatar-profile.js`**: Versioned (`version: 1`) standalone profile schema, `localStorage` auto-save, JSON export/import, URL hash state.
2. **`tests/avatar-stream.test.js` -> `src/avatar-stream.js`**: `captureStream(fps)` + Web Audio outgoing chain + background keep-alive for Tier 1 PWA (`index.html` `?clean=1` & `16:9` Call HD selector).
3. **`tests/dist-package.test.js` -> `scripts/package-dist.js`**: Reproducible `dist/web-pwa/` (`manifest.webmanifest`, `sw.js`, `launch.command`, `launch.bat`, `INSTALL.md`, SHA-256 `dist/manifest.json`) and Tier 3 macOS `CMIOExtension` scaffold (`dist/desktop/macos-cmio/`).

---

## 5. Automated Verification & Release Gates

Run all automated checks after every phase (and as the final pre-release gate):

```bash
# 1. Run full Deno unit, contract, accessibility, and packaging test suite
deno test --allow-read

# 2. Type-check JSDoc annotations across all source modules and build scripts
deno check \
  src/audio-analysis.js \
  src/audio-capture.js \
  src/audio-gpu.js \
  src/camera-capture.js \
  src/camera-gpu.js \
  src/shaders/avatar-shaders.js \
  src/avatar-settings.js \
  src/avatar-audio-pipeline.js \
  src/avatar-engine.js \
  src/avatar-media-bridge.js \
  src/extension/page-bridge-entry.js \
  src/extension/webext-api.js \
  scripts/build-extension.js \
  scripts/build-safari.js \
  scripts/package-cws.js

# 3. Rebuild extension bundle, CWS ZIP + SHA-256 manifest, and Safari Web Extension + Xcode project
deno run --allow-read --allow-write scripts/build-extension.js
deno run --allow-read --allow-write scripts/package-cws.js
deno run --allow-read --allow-write --allow-run scripts/build-safari.js

# 4. Unsigned macOS Safari extension build check (runs without admin/sudo)
xcodebuild -project "safari/Shader Avatar/Shader Avatar.xcodeproj" \
  -scheme "Shader Avatar (macOS)" \
  -configuration Debug \
  -derivedDataPath /tmp/shader-avatar-xcode-derived \
  CODE_SIGNING_ALLOWED=NO \
  build
```

---

## 6. Manual Browser Verification Matrix (Chrome & Safari)

Perform these live-browser checks in Chrome/Chromium (`chrome://extensions` -> Load unpacked `extension/`) and Safari (`Develop` -> `Allow Unsigned Extensions`) after Phase 8:

1. **Camera Capture & DOM Placement (`CAM-1`–`CAM-9`)**:
   - Join a test WebRTC call (`https://meet.google.com` or local HTTPS/localhost `getUserMedia` test harness).
   - Inspect `[data-shader-avatar-host]` in DevTools: confirm `isConnected === true`, in-viewport coordinates (`left: 0`, `top: 0`, `>= 2×2`), `<video>` `readyState >= 2`, `videoWidth > 0`, and hardware track `readyState === "live"`.
   - Toggle **Enable Camera** rapidly (`true -> false -> true`) and unplug/replug a webcam; confirm clean recovery and accurate popup status/error reporting.
2. **Audio Lifecycle, AEC & Call Mute (`SND-1`–`SND-9`)**:
   - Open a call page that calls `getUserMedia({ audio: true })` automatically on lobby load without a preceding click; confirm `AudioContext` unlocks on first gesture (`pointerdown`/`keydown`) and Voice Orb does not get stuck in `0.24` standby.
   - In **Clean Passthrough** mode, verify `stream.getAudioTracks()[0]` is the native mic track (preserving WebRTC AEC).
   - Mute mic inside the call app UI (`track.enabled = false`) and speak: confirm Voice Orb / Singularity stops animating.
   - Clone the returned audio track (`const c = t.clone(); t.stop();`) and confirm `c` keeps transmitting audio.
3. **Popup Controls, Storage & Multi-Frame Tabs (`CTL-1`–`CTL-10`)**:
   - Drag `#voice-fluid` and `#audio-gain` continuously for 5 seconds; confirm zero `MAX_WRITE_OPERATIONS_PER_MINUTE` errors, no slider rubber-banding, `.toFixed(2)` readouts, and persistence across popup close/reopen.
   - Open popup on `chrome://extensions` and on an active call tab with nested iframes; confirm `"Not injected / Reload tab"` vs. active frame status accuracy.
   - Set **Call Mode** to **Virtual Device Only** with `Audio Reactive Shader` checked; verify default `getUserMedia({ audio: true })` is untouched until `Shader Avatar Mic` is chosen.
   - Toggle **Avatar Off** mid-call and confirm virtual devices disappear from `enumerateDevices()` and active interception stops cleanly.
   - Verify **Import JSON**, **Test Mic**, and **Test Camera** on a fresh profile onboard smoothly via `options.html` without losing popup context or leaking `camera.enabled = true`.
   - Focus `#preview-canvas` and press `Cmd+R` / `Ctrl+R` (reload works), press `R` alone (view resets), and verify badge text contrast (`#0b0d12` on `#22d3ee`).
