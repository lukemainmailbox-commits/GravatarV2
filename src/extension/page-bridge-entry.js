import { createAvatarMediaBridge } from "../avatar-media-bridge.js";

/**
 * Message channel tag shared between `page-bridge.js` (`MAIN`) and
 * `content-script.js` (`ISOLATED`).
 * @type {string}
 */
export const SHADER_AVATAR_MSG_SOURCE = "shader-avatar-extension";

/**
 * Installs the virtual avatar bridge and authenticated `MessageChannel` /
 * `window.postMessage` relay on `win`.
 * Idempotent via `win.__SHADER_AVATAR_BRIDGE_INSTALLED__`.
 *
 * @param {any} [win=globalThis]
 * @returns {{ bridge: ReturnType<typeof createAvatarMediaBridge> | null, dispose: () => void }}
 */
export function bootPageBridge(win = globalThis) {
  if (!win || win.__SHADER_AVATAR_BRIDGE_INSTALLED__) {
    return { bridge: null, dispose() {} };
  }
  win.__SHADER_AVATAR_BRIDGE_INSTALLED__ = true;

  const nav = win.navigator;
  if (!nav || !nav.mediaDevices || typeof nav.mediaDevices.getUserMedia !== "function") {
    return { bridge: null, dispose() {} };
  }

  /** @type {string | null} */
  let authToken = null;
  /** @type {MessagePort | null} */
  let authPort = null;

  /** @param {string} type @param {unknown} payload */
  function postToContentScript(type, payload) {
    if (typeof win.postMessage !== "function") return;
    try {
      win.postMessage(
        {
          source: SHADER_AVATAR_MSG_SOURCE,
          type,
          payload,
        },
        "*",
      );
    } catch {
      // Ignore postMessage serialization errors
    }
  }

  const bridge = createAvatarMediaBridge({
    mediaDevices: nav.mediaDevices,
    doc: win.document ?? null,
    AudioContextClass: win.AudioContext ?? win.webkitAudioContext ?? null,
    MediaStreamClass: win.MediaStream ?? globalThis.MediaStream ?? null,
    onStatus(status) {
      postToContentScript("STATUS_UPDATE", status);
    },
  });

  /**
   * Handles messages arriving over the authenticated `MessagePort` or validated
   * against the locked per-document `authToken`.
   *
   * @param {any} data
   */
  function handleAuthenticatedMessage(data) {
    if (!data || data.source !== SHADER_AVATAR_MSG_SOURCE) return;
    if (!authToken || data.token !== authToken) return;

    if (data.type === "SETTINGS_UPDATE" && data.payload) {
      void bridge.updateSettings(data.payload);
    } else if (data.type === "CUSTOM_SHADER_UPDATE" && data.payload) {
      bridge.updateCustomShader(typeof data.payload.glsl === "string" ? data.payload.glsl : "");
    } else if (data.type === "STATUS_REQUEST") {
      postToContentScript("STATUS_UPDATE", bridge.getStatus());
    }
  }

  /** @param {MessageEvent} event */
  function handleMessage(event) {
    if (event.source !== win) return;
    const data = event.data;
    if (!data || data.source !== SHADER_AVATAR_MSG_SOURCE) return;

    if (data.type === "BRIDGE_PING" || data.type === "BRIDGE_HANDSHAKE") {
      const candidateToken = typeof data.token === "string" && data.token.length >= 16
        ? data.token
        : null;

      if (candidateToken) {
        if (authToken === null) {
          authToken = candidateToken;
        }
        if (
          data.token === authToken &&
          !authPort &&
          event.ports &&
          event.ports[0] &&
          typeof event.ports[0].postMessage === "function"
        ) {
          authPort = event.ports[0];
          authPort.onmessage = (portEvent) => {
            handleAuthenticatedMessage(portEvent?.data);
          };
          if (typeof authPort.start === "function") {
            authPort.start();
          }
        }
      }

      if (data.type === "BRIDGE_PING") {
        postToContentScript("BRIDGE_PONG", { installed: true });
      }
      return;
    }

    if (data.type === "SETTINGS_UPDATE" && data.payload) {
      // If a MessageChannel port is established, only accept updates over the port.
      // Otherwise require the unguessable per-document session token.
      if (!authPort && authToken !== null && data.token === authToken) {
        void bridge.updateSettings(data.payload);
      }
      return;
    }

    if (data.type === "CUSTOM_SHADER_UPDATE" && data.payload) {
      if (!authPort && authToken !== null && data.token === authToken) {
        bridge.updateCustomShader(typeof data.payload.glsl === "string" ? data.payload.glsl : "");
      }
      return;
    }

    if (data.type === "STATUS_REQUEST") {
      if (authToken === null || data.token === authToken) {
        postToContentScript("STATUS_UPDATE", bridge.getStatus());
      }
    }
  }

  if (typeof win.addEventListener === "function") {
    win.addEventListener("message", handleMessage);
  }

  postToContentScript("SETTINGS_REQUEST", null);
  postToContentScript("STATUS_UPDATE", bridge.getStatus());

  return {
    bridge,
    dispose() {
      if (typeof win.removeEventListener === "function") {
        win.removeEventListener("message", handleMessage);
      }
      if (authPort && typeof authPort.close === "function") {
        try {
          authPort.close();
        } catch {
          // Ignore port close errors
        }
      }
      authPort = null;
      authToken = null;
      void bridge.uninstall();
      win.__SHADER_AVATAR_BRIDGE_INSTALLED__ = false;
    },
  };
}

if (typeof globalThis.window !== "undefined" && typeof globalThis.navigator !== "undefined") {
  bootPageBridge(globalThis.window);
}
