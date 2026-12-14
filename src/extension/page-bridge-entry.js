/**
 * @fileoverview Entry point for the Manifest V3 `MAIN`-world page bridge.
 * Installs {@link createAvatarMediaBridge} on `navigator.mediaDevices` at
 * `document_start` and syncs settings/status with the `ISOLATED`-world
 * `content-script.js` over `window.postMessage`.
 * @module extension/page-bridge-entry
 */

import { createAvatarMediaBridge } from "../avatar-media-bridge.js";

/**
 * Message channel tag shared between `page-bridge.js` (`MAIN`) and
 * `content-script.js` (`ISOLATED`).
 * @type {string}
 */
export const SHADER_AVATAR_MSG_SOURCE = "shader-avatar-extension";

/**
 * Installs the virtual avatar bridge and `window.postMessage` relay on `win`.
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
        "*"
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

  /** @param {MessageEvent} event */
  function handleMessage(event) {
    if (event.source !== win) return;
    const data = event.data;
    if (!data || data.source !== SHADER_AVATAR_MSG_SOURCE) return;

    if (data.type === "SETTINGS_UPDATE" && data.payload) {
      void bridge.updateSettings(data.payload);
    } else if (data.type === "STATUS_REQUEST") {
      postToContentScript("STATUS_UPDATE", bridge.getStatus());
    } else if (data.type === "BRIDGE_PING") {
      postToContentScript("BRIDGE_PONG", { installed: true });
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
      void bridge.uninstall();
      win.__SHADER_AVATAR_BRIDGE_INSTALLED__ = false;
    },
  };
}

if (typeof globalThis.window !== "undefined" && typeof globalThis.navigator !== "undefined") {
  bootPageBridge(globalThis.window);
}
