# Chrome Web Store Listing & Submission Guide

Copy and paste the fields below directly into the **Chrome Web Store Developer Dashboard** when publishing `dist/cws/shader-avatar-cws-v1.0.1.zip`.

---

## 1. Store Listing Tab

- **Item Name** *(71 / 75 chars)*:
  ```text
  Gravatar V2 — Audio-reactive real-time shader avatars for browser calls
  ```
- **Summary / Short Description** *(126 / 132 chars — matches `manifest.json`)*:
  ```text
  Audio-reactive shader avatars for Google Meet, Zoom, Slack calls, and all in-browser video call platforms (100% local WebGL2).
  ```
- **Category**: `Communication`
- **Language**: `English`

### Full Store Description
```text
Turn any browser-based voice or video call into a personal, privacy-first GLSL visual presence.

Gravatar V2 — Audio-reactive real-time shader avatars for browser calls renders real-time WebGL2 (GLSL ES 3.00) fragment shaders directly into your outgoing WebRTC camera and microphone streams—working seamlessly with Google Meet, Zoom, Slack calls, and all in-browser video call platforms with no OS drivers, virtual webcam installs, or cloud servers required.

FOUR AUDIO-REACTIVE AVATARS
• Voice Orb: A calm, studio-lit 3D liquid glass sphere tuned for human speech frequencies. Smoothly illuminates as you speak and dims into a serene standby glow during silence. Includes 4 studio palettes (Studio Azure, Aurora Silk, Warm Amber, Iridescent Pearl) plus Fluidity and Glow controls.
• Singularity: A relativistic black hole with gravitationally lensed stars, Doppler-beamed accretion disk plasma driven by live FFT frequencies, and a waveform-rippled photon ring. Includes 4 cosmic palettes (Gargantua Gold, Quasar Cyan, Event Crimson, Void Violet) plus Spin and Gravity controls.
• Sonic Horizon: A raymarched retro-futuristic wireframe canyon with a sliced sunset or Midnight Moon nighttime full-moon variant, FFT-sculpted mountain ridges, and an oscilloscope horizon. Includes 5 palettes (Synthwave Sunset, Cyber Teal, Solar Flare, Aurora Borealis, Midnight Moon (Night)) plus Speed, Peaks, steering, altitude zoom, and spring-back controls.
• Custom AI Shader: Describe any avatar in plain English and generate a safe, audio-reactive WebGL2 GLSL ES 3.00 fragment shader using your own API key (Gemini, OpenAI, Anthropic) or a local Ollama endpoint, complete with automatic compile-error repair and a collapsible View / Edit GLSL editor.

DESIGNED FOR REAL VIDEO CALLS
• Works with Google Meet, Zoom (Web), Slack calls (Huddles), Microsoft Teams Web, Discord Web, Jitsi Meet, Gather, and all in-browser video call platforms using WebRTC.
• Two Call Modes:
  1. Replace Default Camera — automatically replaces your default camera stream in calls.
  2. Virtual Device Only — exposes "Shader Avatar Camera" and "Shader Avatar Mic" in your call's device picker.
• Per-Shader Sound & Camera Toggles: Independently opt any shader in or out of audio reactivity or camera layering.
• Pause / Resume, Beat Pulse & 24-Bar FFT Meter: Freeze animation without dropping back to raw webcam passthrough, monitor live FFT spectrum bars and beat pulses, and test Device / Tab audio or Fullscreen preview in a standalone full-tab view (popup.html?standalone=1).
• Accessible Controls & Shortcuts: Double-click the canvas to reset the view, and use single-key shortcuts (1–4, P, F) with a one-click opt-out toggle.
• Outgoing Mic Modes: Choose Clean Passthrough, Studio Voice (gentle high-pass + compression), or Mute (Standby).
• Optional Camera Layer with Privacy Blur: Keep your webcam completely off, or blend a heavily blurred ambient wash of your camera beneath the shader.
• Live Mid-Call Controls & Portable Profiles: Switch shaders, palettes, resolution (720p/480p/360p), or FPS (24/30/60) live during a call, and export/import your settings as JSON.

100% LOCAL RENDERING & PRIVACY-FIRST
• Every WebGL2 frame and Web Audio FFT buffer is computed strictly on your device.
• Built-in shaders make zero network requests. Optional Custom AI mode sends only your text avatar prompt to the LLM endpoint you configure, keeping API keys strictly in local storage.
```

---

## 2. Privacy Practices Tab

### Single Purpose Statement
```text
Renders a local, audio-reactive WebGL2 shader avatar (Voice Orb, Singularity, Sonic Horizon, or optional user-described Custom GLSL) into the user's outgoing browser video and audio streams during web-based voice and video calls.
```

### Permission Justifications
- **`storage`**:
  ```text
  Used solely to save and synchronize the user's local avatar settings (selected shader, palette, slider parameters, output resolution/FPS, audio mode, and optional camera blur preferences) across tabs via chrome.storage.sync (with local fallback), and to store compiled custom GLSL, user-approved custom call-site origins, and optional BYOK LLM credentials strictly in chrome.storage.local.
  ```
- **`activeTab`**:
  ```text
  Used solely when the user opens the toolbar popup to detect the active tab's URL and offer a one-click "Enable on <host>" or "Reload Tab" button on unlisted HTTPS video call sites without requesting the broader "tabs" permission or broad static host permissions.
  ```
- **`scripting`**:
  ```text
  Used solely to register and reconcile persistent document_start content scripts (page-bridge.js and content-script.js) on custom HTTPS call sites explicitly approved by the user via optional_host_permissions.
  ```
- **`optional_host_permissions` (`https://*/*`, `http://localhost/*`, `http://127.0.0.1/*`)**:
  ```text
  Requested strictly one origin at a time when the user explicitly clicks "Enable on <host>" in the popup, adds a custom call site in Setup & Privacy, or configures an LLM provider (Gemini, OpenAI, Anthropic, or a local Ollama/OpenAI-compatible endpoint) so the extension can inject into that chosen call portal or contact that chosen LLM endpoint.
  ```
- **Explicit Built-In `content_scripts` Sites**:
  ```text
  Static content scripts run at document_start only on an explicit allowlist of major WebRTC call platforms and local development hosts: meet.google.com, *.zoom.us, app.slack.com, teams.microsoft.com, teams.live.com, *.discord.com, meet.jit.si, app.gather.town, *.webex.com, *.whereby.com, webrtc.github.io, http://localhost/*, and http://127.0.0.1/*. For any custom or self-hosted HTTPS portal, users opt in per origin from the popup ("Enable on <host>") or Setup & Privacy → Custom Call Sites. The content scripts do not read page DOM content, cookies, form inputs, or network requests, and make zero external network calls.
  ```

### Data Usage Certification
- **Does this extension collect user data?** -> **No** (leave all data-type checkboxes unchecked).
- **Certification checkboxes**:
  - [x] I do not sell or transfer user data to third parties, outside of the approved use cases.
  - [x] I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
  - [x] I do not use or transfer user data to determine creditworthiness or for lending purposes.
- **Privacy Policy URL**: Host `store/privacy-policy.html` on GitHub Pages (or any HTTPS static URL) and paste that HTTPS URL into the Privacy Policy URL field.

---

## 3. Reviewer Verification Instructions (For CWS Review Team)

Include these instructions in the **Testing Instructions** field on the Privacy / Submission tab so reviewers can verify behavior in under 2 minutes:

```text
1. Install the extension and click the toolbar icon ("Gravatar V2") to view the live WebGL2 Voice Orb preview. Switch between "Singularity", "Sonic Horizon" (including Midnight Moon (Night)), and "Custom", and adjust Speed/Peaks/Spin/Gravity/Palette sliders.
2. Open a built-in HTTPS WebRTC call or test page such as https://webrtc.github.io/samples/src/content/getusermedia/gum/ (or join a Google Meet / Jitsi Meet preview). On any unlisted HTTPS site, open the popup and click "Enable on <host>" followed by "Reload Tab" to verify persistent on-demand activation.
3. Click "Open camera" on the test page:
   - In default "Replace Default Camera" mode, the page receives the live WebGL2 Voice Orb video stream directly without requiring a physical webcam.
   - Switch to "Singularity" or "Sonic Horizon" in the extension popup to observe the live stream update immediately in-place, and use "Pause" to freeze animation without dropping to raw webcam passthrough.
4. Switch Call Mode to "Virtual Device Only" in the popup and inspect navigator.mediaDevices.enumerateDevices() (or a call app's device picker) to see "Shader Avatar Camera" and "Shader Avatar Mic".
5. No login, payment, or external server account is required. All rendering is 100% local.
```

---

## 4. Upload Assets Checklist

| Dashboard Field | File in Repository | Specification |
| --- | --- | --- |
| **Package ZIP** | `dist/cws/shader-avatar-cws-v1.0.1.zip` | MV3 root `manifest.json`, policy-audited |
| **Store Icon** | `store/assets/store-icon-128x128.png` | `128×128` PNG (96×96 artwork + 16px safe padding) |
| **Screenshot 1** | `store/assets/screenshot-1-voice-orb-1280x800.png` | `1280×800` opaque 24-bit RGB PNG |
| **Screenshot 2** | `store/assets/screenshot-2-singularity-1280x800.png` | `1280×800` opaque 24-bit RGB PNG |
| **Small Promo Tile** | `store/assets/promo-small-440x280.png` | `440×280` opaque 24-bit RGB PNG |
| **Marquee Promo Tile** | `store/assets/promo-marquee-1400x560.png` | `1400×560` opaque 24-bit RGB PNG |
| **Privacy Policy** | `store/privacy-policy.html` (host over HTTPS) | Zero data collection, MV3 Limited Use compliant |
