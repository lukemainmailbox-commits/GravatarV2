/**
 * @fileoverview Manifest V3 service worker for Shader Avatar.
 * Initializes default settings in `chrome.storage` and keeps the toolbar
 * action badge synchronized with avatar active state.
 */

import { DEFAULT_AVATAR_SETTINGS, sanitizeAvatarSettings } from "./lib/avatar-settings.js";

const STORAGE_KEY = "shaderAvatarSettings";
const ext = /** @type {any} */ (globalThis).chrome;

/**
 * Returns `chrome.storage.sync` when available, otherwise `chrome.storage.local`.
 */
function getStorageArea() {
  if (!ext?.storage) return null;
  return ext.storage.sync ?? ext.storage.local ?? null;
}

/**
 * Updates the extension toolbar badge based on avatar enabled state.
 * @param {boolean} enabled
 */
async function updateBadge(enabled) {
  if (!ext?.action) return;
  try {
    await ext.action.setBadgeText({ text: enabled ? "ON" : "" });
    if (enabled && typeof ext.action.setBadgeBackgroundColor === "function") {
      await ext.action.setBadgeBackgroundColor({ color: "#22d3ee" });
    }
  } catch {
    // Ignore badge errors if action API is unavailable
  }
}

async function initDefaultsAndBadge() {
  const area = getStorageArea();
  if (!area) return;
  try {
    const res = await area.get(STORAGE_KEY);
    const current = res?.[STORAGE_KEY];
    const sanitized = current
      ? sanitizeAvatarSettings(current)
      : sanitizeAvatarSettings(DEFAULT_AVATAR_SETTINGS);
    if (!current) {
      await area.set({ [STORAGE_KEY]: sanitized });
    }
    await updateBadge(sanitized.enabled);
  } catch {
    // Ignore storage initialization errors
  }
}

if (ext?.runtime?.onInstalled) {
  ext.runtime.onInstalled.addListener(() => {
    void initDefaultsAndBadge();
  });
}

if (ext?.runtime?.onStartup) {
  ext.runtime.onStartup.addListener(() => {
    void initDefaultsAndBadge();
  });
}

if (ext?.storage?.onChanged) {
  ext.storage.onChanged.addListener((changes) => {
    const change = changes?.[STORAGE_KEY];
    if (!change) return;
    const next = sanitizeAvatarSettings(change.newValue);
    void updateBadge(next.enabled);
  });
}
