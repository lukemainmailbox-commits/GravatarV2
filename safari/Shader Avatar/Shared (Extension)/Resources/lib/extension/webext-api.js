/**
 * @fileoverview Cross-browser WebExtension API adapter (`browser.*` / `chrome.*`)
 * with resilient `storage.sync` -> `storage.local` -> `localStorage` fallback
 * for Chrome, Edge, Safari, and standalone preview tabs.
 * @module extension/webext-api
 */

import { DEFAULT_AVATAR_SETTINGS, sanitizeAvatarSettings } from "../avatar-settings.js";

/**
 * Storage key used across `chrome.storage` / `browser.storage` and `localStorage`.
 * @type {string}
 */
export const AVATAR_STORAGE_KEY = "shaderAvatarSettings";

/**
 * @typedef {import("../avatar-settings.js").AvatarSettings} AvatarSettings
 */

/**
 * Returns the active WebExtension namespace (`browser` preferred for Safari/Firefox,
 * falling back to `chrome` for Chromium).
 *
 * @param {any} [root=globalThis]
 * @returns {any}
 */
export function getWebExtApi(root = globalThis) {
  if (!root) return null;
  return root.browser ?? root.chrome ?? null;
}

/**
 * Reads `AvatarSettings` from `storage.sync`, falling back to `storage.local`
 * (e.g., Safari when iCloud sync is off) and finally `localStorage`.
 *
 * @param {any} [root=globalThis]
 * @returns {Promise<AvatarSettings>}
 */
export async function loadStoredAvatarSettings(root = globalThis) {
  const api = getWebExtApi(root);
  const areas = [api?.storage?.sync, api?.storage?.local].filter(Boolean);

  for (const area of areas) {
    try {
      const res = await area.get(AVATAR_STORAGE_KEY);
      if (res && res[AVATAR_STORAGE_KEY]) {
        return sanitizeAvatarSettings(res[AVATAR_STORAGE_KEY]);
      }
    } catch {
      // Try next storage area (Safari storage.sync rejects when iCloud sync is disabled)
    }
  }

  try {
    const raw = root?.localStorage?.getItem?.(AVATAR_STORAGE_KEY);
    if (raw) {
      return sanitizeAvatarSettings(JSON.parse(raw));
    }
  } catch {
    // Ignore localStorage unavailability or malformed JSON
  }

  return sanitizeAvatarSettings(DEFAULT_AVATAR_SETTINGS);
}

/**
 * Persists sanitized `AvatarSettings` to `storage.sync` (falling back to
 * `storage.local` if `sync` rejects) and mirrors to `localStorage` when available.
 *
 * @param {unknown} settings
 * @param {any} [root=globalThis]
 * @returns {Promise<AvatarSettings>}
 */
export async function saveStoredAvatarSettings(settings, root = globalThis) {
  const clean = sanitizeAvatarSettings(settings);
  const api = getWebExtApi(root);
  const areas = [api?.storage?.sync, api?.storage?.local].filter(Boolean);

  for (const area of areas) {
    try {
      await area.set({ [AVATAR_STORAGE_KEY]: clean });
      break;
    } catch {
      // Fall back to storage.local
    }
  }

  try {
    root?.localStorage?.setItem?.(AVATAR_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore localStorage unavailability or quota errors
  }

  return clean;
}

/**
 * Subscribes to `storage.onChanged` updates for {@link AVATAR_STORAGE_KEY}.
 *
 * @param {(next: AvatarSettings) => void} onChange
 * @param {any} [root=globalThis]
 * @returns {() => void} Unsubscribe callback.
 */
export function subscribeAvatarSettingsChanges(onChange, root = globalThis) {
  const api = getWebExtApi(root);
  const onChanged = api?.storage?.onChanged;
  if (!onChanged || typeof onChanged.addListener !== "function") {
    return () => {};
  }

  /** @param {Record<string, any>} changes */
  function listener(changes) {
    const change = changes?.[AVATAR_STORAGE_KEY];
    if (!change || !change.newValue) return;
    onChange(sanitizeAvatarSettings(change.newValue));
  }

  onChanged.addListener(listener);
  return () => {
    if (typeof onChanged.removeListener === "function") {
      onChanged.removeListener(listener);
    }
  };
}

/**
 * Updates the toolbar action badge (`"ON"` or `""`) safely across Chrome and Safari.
 *
 * @param {boolean} enabled
 * @param {any} [root=globalThis]
 * @returns {Promise<void>}
 */
export async function updateExtensionBadge(enabled, root = globalThis) {
  const api = getWebExtApi(root);
  if (!api?.action || typeof api.action.setBadgeText !== "function") return;
  try {
    await api.action.setBadgeText({ text: enabled ? "ON" : "" });
    if (enabled && typeof api.action.setBadgeBackgroundColor === "function") {
      await api.action.setBadgeBackgroundColor({ color: "#22d3ee" });
    }
  } catch {
    // Ignore badge errors on platforms without badge color support
  }
}

/**
 * Opens the extension's Setup & Privacy options page, falling back to
 * `window.open` when running in a standalone preview tab.
 *
 * @param {string} [fallbackUrl="options.html"]
 * @param {any} [root=globalThis]
 * @returns {Promise<void>}
 */
export async function openExtensionOptions(fallbackUrl = "options.html", root = globalThis) {
  const api = getWebExtApi(root);
  if (api?.runtime && typeof api.runtime.openOptionsPage === "function") {
    try {
      await api.runtime.openOptionsPage();
      return;
    } catch {
      // Fall back to opening options.html in a new tab
    }
  }
  if (typeof root?.open === "function") {
    root.open(fallbackUrl, "_blank", "noopener");
  }
}

/**
 * Queries the active tab's content script for its live avatar bridge status.
 *
 * @param {any} [root=globalThis]
 * @returns {Promise<{ available: boolean, status: any }>}
 */
export async function queryActiveTabStatus(root = globalThis) {
  const api = getWebExtApi(root);
  if (!api?.tabs || typeof api.tabs.query !== "function" || typeof api.tabs.sendMessage !== "function") {
    return { available: false, status: null };
  }
  try {
    const tabs = await api.tabs.query({ active: true, currentWindow: true });
    const tab = tabs?.[0];
    if (!tab?.id) {
      return { available: true, status: null };
    }
    const resp = await api.tabs.sendMessage(tab.id, { type: "GET_TAB_STATUS" });
    return { available: true, status: resp?.status ?? null };
  } catch {
    return { available: true, status: null };
  }
}
