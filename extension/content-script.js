/**
 * @fileoverview ISOLATED-world content script bridging `chrome.storage` settings
 * and `popup.js` status queries with the `MAIN`-world `page-bridge.js` over
 * `window.postMessage`.
 */
(() => {
  const MSG_SOURCE = "shader-avatar-extension";
  const STORAGE_KEY = "shaderAvatarSettings";
  const ext = globalThis.chrome;

  let latestStatus = null;

  function getStorageArea() {
    if (!ext || !ext.storage) return null;
    return ext.storage.sync || ext.storage.local || null;
  }

  function postSettingsToPage(settings) {
    if (!settings) return;
    try {
      window.postMessage(
        {
          source: MSG_SOURCE,
          type: "SETTINGS_UPDATE",
          payload: settings,
        },
        "*"
      );
    } catch {
      // Ignore postMessage errors in restricted frames
    }
  }

  async function pushStoredSettings() {
    const area = getStorageArea();
    if (!area) return;
    try {
      const data = await area.get(STORAGE_KEY);
      if (data && data[STORAGE_KEY]) {
        postSettingsToPage(data[STORAGE_KEY]);
      }
    } catch {
      // Ignore storage read errors
    }
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || msg.source !== MSG_SOURCE) return;

    if (msg.type === "SETTINGS_REQUEST") {
      void pushStoredSettings();
    } else if (msg.type === "STATUS_UPDATE") {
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
      try {
        window.postMessage(
          {
            source: MSG_SOURCE,
            type: "STATUS_REQUEST",
            payload: null,
          },
          "*"
        );
      } catch {
        // Ignore
      }
      sendResponse({ ok: true, status: latestStatus });
      return false;
    });
  }

  void pushStoredSettings();
})();
