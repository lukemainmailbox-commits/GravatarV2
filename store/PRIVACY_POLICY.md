# Privacy Policy — Gravatar V2 (Voice Orb, Singularity, Sonic Horizon & Custom)

**Effective Date:** December 23, 2026  
**Extension Name:** Gravatar V2 — Audio-reactive real-time shader avatars for browser calls  

## 1. Overview

**Gravatar V2** is a privacy-first browser extension that renders audio-reactive WebGL2 (GLSL ES 3.00) avatars (**Voice Orb**, **Singularity**, **Sonic Horizon**, and optional user-described **Custom** shaders) directly into your outgoing WebRTC video and audio streams during browser-based voice and video calls.

Your privacy is built into the architecture: **we do not collect, track, store on developer servers, sell, or share any personal data.**

---

## 2. Information We Do Not Collect

Gravatar V2 does **not** collect, log, or transmit to any external server:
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
- Your avatar preferences (selected shader, palette, fluidity/glow/spin/gravity sliders, audio mode, resolution, frame rate, camera blend options, and custom prompt metadata) are stored locally using the browser's `chrome.storage.sync` (with `chrome.storage.local` fallback).
- Compiled custom GLSL source and optional LLM provider credentials (`chrome.storage.local` only) are never synced to `chrome.storage.sync`, never included in JSON exports containing API keys, and never exposed to web pages.
- If you sign into Chrome with browser sync enabled, Chrome itself syncs these non-personal preference numbers across your own Chrome profiles. The extension developer has zero access to this data.
- You can export your settings as a local `.json` file or reset them to defaults at any time from the popup or **Setup & Privacy** options page.

### 3.3 Optional Custom AI Shader Generation (BYOK / Local LLM)
- **Opt-in only:** Built-in **Voice Orb**, **Singularity**, and **Sonic Horizon** modes make **zero** network requests.
- **What is sent when you click Generate:** Only the text avatar description you type (and any WebGL2 GLSL compiler error log during automatic repair) is sent directly from the extension's background service worker to the LLM endpoint you explicitly configure (such as Gemini, OpenAI, Anthropic, or a local Ollama instance).
- **What is never sent:** Camera frames, microphone audio, call participants, browsing history, cookies, and web-page DOM content are never sent to any LLM endpoint.

---

## 4. Permissions Explanation

- **`storage`**: Used solely to persist and sync your local avatar preferences across browser sessions and tabs, and to keep compiled custom GLSL, user-approved custom call-site origins, and optional API keys locally in `chrome.storage.local`.
- **`activeTab`**: Used only when you open the toolbar popup so the extension can check the current tab's URL and offer **Enable on `<host>`** or **Reload Tab** on unlisted HTTPS call sites without requesting broad `tabs` access.
- **`scripting`**: Used solely to register and reconcile persistent `document_start` content scripts (`page-bridge.js` and `content-script.js`) for custom call sites you explicitly enable.
- **`optional_host_permissions` (`https://*/*`, `http://localhost/*`, `http://127.0.0.1/*`)**: Requested on demand one origin at a time when you click **Enable on `<host>`**, add a site under **Setup & Privacy → Custom Call Sites**, or configure an LLM endpoint to generate GLSL shader code.
- **Explicit Built-In Content Scripts**: Static `content_scripts` inject automatically only on major WebRTC call platforms (`meet.google.com`, `*.zoom.us`, `app.slack.com`, `teams.microsoft.com`, `teams.live.com`, `*.discord.com`, `meet.jit.si`, `app.gather.town`, `*.webex.com`, `*.whereby.com`, `webrtc.github.io`) plus `http://localhost/*` and `http://127.0.0.1/*`. Content scripts never read page text, cookies, or network traffic and make **zero** network requests.

---

## 5. Marketplace Privacy Declarations

- **Chrome Web Store & Microsoft Edge Add-ons (Limited Use):** Gravatar V2 adheres strictly to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq/), including the Limited Use requirements. The extension developer collects no telemetry or user data, and user data is never used for advertising, profiling, data brokering, or developer-operated AI/ML training.
- **Firefox Add-ons (AMO):** Declared with `data_collection_permissions: { required: ["none"] }`. Optional Custom AI communicates strictly with an endpoint configured by the user.
- **Apple App Store (Safari):** App Privacy nutrition label is **Data Not Collected**.

---

## 6. Contact & Updates

If this privacy policy is updated in a future release, the revised policy will be published alongside the extension release notes and updated effective date. Questions or issues can be reported via the public Support URL: https://github.com/lukemainmailbox-commits/Shader-Avatar-Manager/issues.
