# Privacy Policy — Shader Avatar (Voice Orb & Singularity)

**Effective Date:** December 14, 2026  
**Extension Name:** Shader Avatar — Voice Orb & Singularity  

## 1. Overview

**Shader Avatar** is a 100% client-side browser extension that renders audio-reactive WebGL2 (GLSL ES 3.00) avatars (**Voice Orb** and **Singularity**) directly into your outgoing WebRTC video and audio streams during browser-based voice and video calls.

Your privacy is built into the architecture: **we do not collect, transmit, store, sell, or share any personal data.**

---

## 2. Information We Do Not Collect

Shader Avatar does **not** collect, log, or transmit to any external server:
- Webcam video frames, images, or facial data
- Microphone audio streams, speech recordings, or transcripts
- Website URLs, browsing history, DOM content, form inputs, or cookies
- Call participant names, meeting IDs, or chat messages
- IP addresses, device identifiers, analytics, or crash telemetry

---

## 3. How Local Media & Settings Are Processed

### 3.1 Camera & Microphone Inputs
- **On-Device Processing Only:** Whenever you join a video call or test your devices in the extension popup, microphone audio and optional webcam frames are processed strictly inside your browser tab on your local CPU and GPU using Web Audio (`AnalyserNode`) and WebGL2 (`canvas.captureStream`).
- **Camera Off by Default:** Your physical webcam is never accessed unless you explicitly enable the optional **Camera Layer** in the extension controls.
- **Privacy Blur by Default:** When the optional camera layer is enabled, **Privacy Blur** is enabled by default to downsample camera pixels into an unrecognizable ambient color wash.
- **Immediate Hardware Teardown:** Disabling the camera layer or ending your call immediately stops the underlying hardware `MediaStreamTrack`.

### 3.2 Extension Settings (`chrome.storage`)
- Your avatar preferences (selected shader, palette, fluidity/glow/spin/gravity sliders, audio mode, resolution, frame rate, and camera blend options) are stored locally using the browser's `chrome.storage.sync` (with `chrome.storage.local` fallback).
- If you sign into Chrome with browser sync enabled, Chrome itself syncs these non-personal preference numbers across your own Chrome profiles. The extension developer has zero access to this data.
- You can export your settings as a local `.json` file or reset them to defaults at any time from the popup or **Setup & Privacy** options page.

---

## 4. Permissions Explanation

- **`storage`**: Used solely to persist and sync your local avatar preferences across browser sessions and tabs.
- **Content Scripts (`https://*/*`)**: Required so the extension can register its virtual media bridge (`navigator.mediaDevices.enumerateDevices` and `getUserMedia`) on any HTTPS web video call platform (including Google Meet, Zoom Web, Microsoft Teams Web, Discord Web, Slack Huddles, Jitsi, and self-hosted enterprise or telehealth WebRTC apps). The extension never reads page text, cookies, or network traffic and makes **zero** network requests.

---

## 5. Chrome Web Store Limited Use Compliance

Shader Avatar adheres strictly to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq/), including the Limited Use requirements. Because no user data leaves your device and no remote servers are contacted, user data is never used for advertising, profiling, data brokering, or AI/ML training.

---

## 6. Contact & Updates

If this privacy policy is updated in a future release, the revised policy will be published alongside the extension release notes and updated effective date. Questions or issues can be reported via the project's public repository issue tracker.
