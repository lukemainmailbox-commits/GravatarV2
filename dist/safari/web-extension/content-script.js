/**
 * @fileoverview ISOLATED-world content script bridging WebExtension storage
 * (`browser.storage` / `chrome.storage`) and `popup.js` status queries with
 * the `MAIN`-world `page-bridge.js` over `window.postMessage`.
 *
 * Includes a `BRIDGE_PING` / `BRIDGE_PONG` handshake and automatic script-tag
 * injection fallback for Safari 16.4–17.x where static `world: "MAIN"` is not
 * supported.
 */
(() => {
  const MSG_SOURCE = "shader-avatar-extension";
  const STORAGE_KEY = "shaderAvatarSettings";
  const ext = globalThis.browser || globalThis.chrome;

  let latestStatus = null;
  let bridgeDetected = false;
  let fallbackInjected = false;

  function postToPage(type, payload) {
    try {
      window.postMessage(
        {
          source: MSG_SOURCE,
          type,
          payload,
        },
        "*"
      );
    } catch {
      // Ignore postMessage errors in restricted frames
    }
  }

  function postSettingsToPage(settings) {
    if (!settings) return;
    postToPage("SETTINGS_UPDATE", settings);
  }

  async function pushStoredSettings() {
    if (!ext || !ext.storage) return;
    const areas = [ext.storage.sync, ext.storage.local].filter(Boolean);
    for (const area of areas) {
      try {
        const data = await area.get(STORAGE_KEY);
        if (data && data[STORAGE_KEY]) {
          postSettingsToPage(data[STORAGE_KEY]);
          return;
        }
      } catch {
        // Fall back from sync -> local on Safari when iCloud sync is unavailable
      }
    }
  }

  function injectFallbackBridgeScript() {
    if (bridgeDetected || fallbackInjected) return;
    if (!ext || !ext.runtime || typeof ext.runtime.getURL !== "function") return;
    const parent = document.head || document.documentElement;
    if (!parent || typeof document.createElement !== "function") return;

    fallbackInjected = true;
    try {
      const script = document.createElement("script");
      script.src = ext.runtime.getURL("page-bridge.js");
      script.async = false;
      const cleanup = () => {
        try {
          script.remove();
        } catch {
          // Ignore
        }
      };
      script.addEventListener("load", cleanup);
      script.addEventListener("error", cleanup);
      parent.appendChild(script);
    } catch {
      // Ignore DOM/CSP injection blocks
    }
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || msg.source !== MSG_SOURCE) return;

    if (msg.type === "BRIDGE_PONG") {
      bridgeDetected = true;
    } else if (msg.type === "SETTINGS_REQUEST") {
      bridgeDetected = true;
      void pushStoredSettings();
    } else if (msg.type === "STATUS_UPDATE") {
      bridgeDetected = true;
      latestStatus = msg.payload ?? null;
    }
  });

  if (ext && ext.storage && ext.storage.onChanged) {
    ext.storage.onChanged.addListener((changes) => {
      const change = changes && changes[STORAGE_KEY];
      if (change && change.newValue) {
        postSettingsToPage(change.newValue);
      }
    });
  }

  if (ext && ext.runtime && ext.runtime.onMessage) {
    ext.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || message.type !== "GET_TAB_STATUS") return false;
      postToPage("STATUS_REQUEST", null);
      sendResponse({ ok: true, status: latestStatus });
      return false;
    });
  }

  postToPage("BRIDGE_PING", null);
  setTimeout(injectFallbackBridgeScript, 60);
  void pushStoredSettings();
})();
