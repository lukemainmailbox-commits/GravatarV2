(() => {
  const MSG_SOURCE = "shader-avatar-extension";
  const STORAGE_KEY = "shaderAvatarSettings";
  const CUSTOM_SHADER_KEY = "shaderAvatarCustomShader";
  const win = globalThis.window ?? globalThis;
  const doc = globalThis.document ?? win.document ?? null;
  const ext = globalThis.browser || globalThis.chrome;

  let latestStatus = null;
  let bridgeDetected = false;
  let fallbackInjected = false;
  let fallbackTimerId = null;
  let handshakeSent = false;
  let bridgePort = null;
  let latestObservedStamp = 0;
  /** @type {Set<(status: any) => void>} */
  const statusWaiters = new Set();

  function createSessionToken() {
    try {
      const bytes = new Uint8Array(16);
      if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === "function") {
        globalThis.crypto.getRandomValues(bytes);
      } else {
        for (let i = 0; i < bytes.length; i++) {
          bytes[i] = Math.floor(Math.random() * 256);
        }
      }
      return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    } catch {
      return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}-${
        Math.random().toString(16).slice(2)
      }`;
    }
  }

  const sessionToken = createSessionToken();

  function readUpdatedAt(raw) {
    if (!raw || typeof raw !== "object") return 0;
    return typeof raw._updatedAt === "number" && Number.isFinite(raw._updatedAt)
      ? raw._updatedAt
      : 0;
  }

  function clearFallbackTimer() {
    if (fallbackTimerId !== null) {
      clearTimeout(fallbackTimerId);
      fallbackTimerId = null;
    }
  }

  function ensureHandshakeChannel(type = "BRIDGE_HANDSHAKE") {
    if (handshakeSent) return;
    if (typeof win.postMessage !== "function") return;
    try {
      if (typeof MessageChannel === "function") {
        const channel = new MessageChannel();
        bridgePort = channel.port1;
        if (typeof bridgePort.start === "function") {
          bridgePort.start();
        }
        handshakeSent = true;
        win.postMessage(
          {
            source: MSG_SOURCE,
            type,
            token: sessionToken,
            payload: null,
          },
          "*",
          [channel.port2],
        );
        return;
      }
    } catch {
      bridgePort = null;
    }

    handshakeSent = true;
    try {
      win.postMessage(
        {
          source: MSG_SOURCE,
          type,
          token: sessionToken,
          payload: null,
        },
        "*",
      );
    } catch {
      // Ignore postMessage errors in restricted frames
    }
  }

  function postToPage(type, payload) {
    if (
      bridgeDetected &&
      bridgePort &&
      (type === "SETTINGS_UPDATE" || type === "CUSTOM_SHADER_UPDATE" || type === "STATUS_REQUEST")
    ) {
      try {
        bridgePort.postMessage({
          source: MSG_SOURCE,
          type,
          token: sessionToken,
          payload,
        });
        return;
      } catch {
        bridgePort = null;
      }
    }
    if (typeof win.postMessage !== "function") return;
    try {
      win.postMessage(
        {
          source: MSG_SOURCE,
          type,
          token: sessionToken,
          payload,
        },
        "*",
      );
    } catch {
      // Ignore postMessage errors in restricted frames
    }
  }

  function postSettingsToPage(settings, { force = false } = {}) {
    if (!settings) return;
    const stamp = readUpdatedAt(settings);
    if (stamp > 0) {
      if (stamp < latestObservedStamp) return;
      if (!force && stamp === latestObservedStamp) return;
      latestObservedStamp = stamp;
    }
    postToPage("SETTINGS_UPDATE", settings);
  }

  function postCustomShaderToPage(record) {
    if (!record || typeof record !== "object") return;
    const glsl = typeof record.glsl === "string" ? record.glsl : "";
    postToPage("CUSTOM_SHADER_UPDATE", { glsl });
  }

  async function pushStoredSettings({ force = false } = {}) {
    if (!ext || !ext.storage) return;

    async function readArea(area, key) {
      if (!area || typeof area.get !== "function") return null;
      try {
        const data = await area.get(key);
        return data && data[key] ? data[key] : null;
      } catch {
        return null;
      }
    }

    const [syncVal, localVal, customVal] = await Promise.all([
      readArea(ext.storage.sync, STORAGE_KEY),
      readArea(ext.storage.local, STORAGE_KEY),
      readArea(ext.storage.local, CUSTOM_SHADER_KEY),
    ]);

    if (customVal) {
      postCustomShaderToPage(customVal);
    }

    let chosen = null;
    if (syncVal && localVal) {
      chosen = readUpdatedAt(localVal) > readUpdatedAt(syncVal) ? localVal : syncVal;
    } else {
      chosen = syncVal || localVal;
    }

    if (chosen) {
      postSettingsToPage(chosen, { force });
    }
  }

  function canInjectFallbackScript() {
    try {
      const manifest = ext?.runtime?.getManifest?.();
      const war = manifest?.web_accessible_resources;
      if (Array.isArray(war)) {
        return war.some(
          (entry) => Array.isArray(entry?.resources) && entry.resources.includes("page-bridge.js"),
        );
      }
      return Boolean(globalThis.browser && !manifest);
    } catch {
      return false;
    }
  }

  function injectFallbackBridgeScript() {
    fallbackTimerId = null;
    if (bridgeDetected || fallbackInjected) return;
    if (!canInjectFallbackScript()) return;
    if (!ext || !ext.runtime || typeof ext.runtime.getURL !== "function") return;
    if (!doc) return;
    const parent = doc.head || doc.documentElement;
    if (!parent || typeof doc.createElement !== "function") return;

    fallbackInjected = true;
    try {
      const script = doc.createElement("script");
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

  if (typeof win.addEventListener === "function") {
    win.addEventListener("message", (event) => {
      if (event.source !== win) return;
      const msg = event.data;
      if (!msg || msg.source !== MSG_SOURCE) return;

      if (msg.type === "BRIDGE_PONG") {
        bridgeDetected = true;
        clearFallbackTimer();
        ensureHandshakeChannel("BRIDGE_HANDSHAKE");
      } else if (msg.type === "SETTINGS_REQUEST") {
        bridgeDetected = true;
        clearFallbackTimer();
        ensureHandshakeChannel("BRIDGE_HANDSHAKE");
        void pushStoredSettings({ force: true });
      } else if (msg.type === "STATUS_UPDATE") {
        bridgeDetected = true;
        clearFallbackTimer();
        ensureHandshakeChannel("BRIDGE_HANDSHAKE");
        latestStatus = msg.payload ?? null;
        if (statusWaiters.size > 0) {
          for (const resolveWaiter of [...statusWaiters]) {
            resolveWaiter(latestStatus);
          }
          statusWaiters.clear();
        }
      }
    });
  }

  if (ext && ext.storage && ext.storage.onChanged) {
    ext.storage.onChanged.addListener((changes, areaName) => {
      const change = changes && changes[STORAGE_KEY];
      if (change && change.newValue) {
        postSettingsToPage(change.newValue);
      }
      if (!areaName || areaName === "local") {
        const customChange = changes && changes[CUSTOM_SHADER_KEY];
        if (customChange && customChange.newValue) {
          postCustomShaderToPage(customChange.newValue);
        }
      }
    });
  }

  if (ext && ext.runtime && ext.runtime.onMessage) {
    ext.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || message.type !== "GET_TAB_STATUS") return false;
      let settled = false;
      let timerId = null;

      /** @param {any} status */
      const finish = (status) => {
        if (settled) return;
        settled = true;
        statusWaiters.delete(finish);
        if (timerId !== null) {
          clearTimeout(timerId);
          timerId = null;
        }
        try {
          sendResponse({ ok: true, status });
        } catch {
          // Ignore closed message channel errors
        }
      };

      statusWaiters.add(finish);
      timerId = setTimeout(() => {
        finish(latestStatus);
      }, 150);
      postToPage("STATUS_REQUEST", null);
      return true;
    });
  }

  // Send BRIDGE_PING on window first; establish MessageChannel handshake once bridge responds
  // (or immediately if bridge is already listening and replies BRIDGE_PONG).
  postToPage("BRIDGE_PING", null);
  if (canInjectFallbackScript()) {
    fallbackTimerId = setTimeout(injectFallbackBridgeScript, 60);
  }
  void pushStoredSettings();
})();
