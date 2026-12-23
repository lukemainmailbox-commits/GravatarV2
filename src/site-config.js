export const SITE_VERSION = "1.0.0";

export const SUPPORT_URL =
  "https://github.com/lukemainmailbox-commits/Shader-Avatar-Manager/issues";

export const STORE_LISTINGS = Object.freeze([
  Object.freeze({
    id: "chrome",
    name: "Chrome Web Store",
    browsers: "Chrome, Brave, Arc, Opera, Vivaldi",
    status: "coming-soon",
    price: "Free",
    url: "",
    minVersion: "Chrome 111+",
    installHint: "Install free from the Chrome Web Store for Chrome, Brave, Arc, Opera, and Vivaldi.",
  }),
  Object.freeze({
    id: "firefox",
    name: "Firefox Add-ons (AMO)",
    browsers: "Firefox",
    status: "coming-soon",
    price: "Free",
    url: "",
    minVersion: "Firefox 140+",
    installHint: "Install free from Firefox Add-ons (AMO) for Firefox 140+.",
  }),
  Object.freeze({
    id: "safari",
    name: "Apple App Store (Safari)",
    browsers: "Safari (macOS, iOS & iPadOS)",
    status: "coming-soon",
    price: "Free",
    url: "",
    minVersion: "Safari 16.4+",
    installHint: "Install free from the Apple App Store for Safari on macOS, iOS, and iPadOS.",
  }),
  Object.freeze({
    id: "edge",
    name: "Microsoft Edge Add-ons",
    browsers: "Microsoft Edge",
    status: "coming-soon",
    price: "Free",
    url: "",
    minVersion: "Edge 111+",
    installHint: "Install free from Microsoft Edge Add-ons (or directly from the Chrome Web Store).",
  }),
]);

export const SUPPORTED_PLATFORMS = Object.freeze([
  Object.freeze({ name: "Google Meet", note: "Works out of the box in Chrome, Edge, Firefox & Safari" }),
  Object.freeze({ name: "Zoom Web", note: "Use the browser client via Join from Your Browser" }),
  Object.freeze({ name: "Microsoft Teams Web", note: "Works directly in browser-based meetings" }),
  Object.freeze({ name: "Discord Web", note: "Supports camera and voice channels in browser" }),
  Object.freeze({ name: "Slack Huddles", note: "Works in browser Huddles with video and audio" }),
  Object.freeze({ name: "Jitsi Meet", note: "Works on meet.jit.si and self-hosted HTTPS instances" }),
  Object.freeze({ name: "Gather", note: "Drop-in camera and mic avatar for virtual spaces" }),
  Object.freeze({ name: "Any HTTPS WebRTC app", note: "Standard getUserMedia & enumerateDevices support" }),
]);

export const AVATAR_MODES = Object.freeze([
  Object.freeze({
    id: "voice",
    name: "Voice Orb",
    summary: "Calm, studio-lit 3D liquid glass sphere tuned for human speech with silence dimming.",
  }),
  Object.freeze({
    id: "singularity",
    name: "Singularity",
    summary: "Relativistic black hole with gravitational lensing and an FFT-reactive accretion disk.",
  }),
  Object.freeze({
    id: "horizon",
    name: "Sonic Horizon",
    summary: "Raymarched wireframe canyon and sliced sunset, including the Midnight Moon night palette.",
  }),
  Object.freeze({
    id: "custom",
    name: "Custom AI",
    summary: "Extension mode: describe any avatar in plain English via BYOK or local Ollama GLSL generation.",
  }),
]);

export function detectBrowserTarget(navigatorObj) {
  const ua = typeof navigatorObj?.userAgent === "string" ? navigatorObj.userAgent : "";
  if (!ua) return "unknown";
  // Edge includes Chrome/ and Safari/, and Chromium includes Safari/, so check most-specific tokens first.
  if (/\bEdg(?:A|iOS)?\//i.test(ua)) return "edge";
  if (/\b(?:Firefox|FxiOS)\//i.test(ua)) return "firefox";
  if (/\b(?:Chrome|Chromium|CriOS|OPR|Vivaldi)\//i.test(ua)) return "chrome";
  if (/\bSafari\//i.test(ua)) return "safari";
  return "unknown";
}

export function resolveStoreAction(listing) {
  if (listing && listing.status === "live" && typeof listing.url === "string") {
    const trimmed = listing.url.trim();
    if (trimmed) {
      try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === "https:" && parsed.hostname) {
          return {
            href: parsed.href,
            external: true,
            badge: null,
            label: `Install on ${listing.name}`,
          };
        }
      } catch {
        // Fall through to safe local-install fallback.
      }
    }
  }
  return {
    href: "./docs.html#browsers",
    external: false,
    badge: "Coming Soon",
    label: "Browser setup guide",
  };
}
