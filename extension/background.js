/**
 * @fileoverview Manifest V3 service worker / background script for Shader Avatar.
 * Initializes default settings in extension storage and keeps the toolbar
 * action badge synchronized with avatar active state across Chrome & Safari.
 */

import { DEFAULT_AVATAR_SETTINGS } from "./lib/avatar-settings.js";
import {
  AVATAR_STORAGE_KEY,
  getWebExtApi,
  loadStoredAvatarSettings,
  saveStoredAvatarSettings,
  subscribeAvatarSettingsChanges,
  updateExtensionBadge,
} from "./lib/extension/webext-api.js";

const ext = getWebExtApi();

async function initDefaultsAndBadge() {
  if (!ext?.storage) return;
  let existing = null;
  for (const area of [ext.storage.sync, ext.storage.local].filter(Boolean)) {
    try {
      const res = await area.get(AVATAR_STORAGE_KEY);
      if (res?.[AVATAR_STORAGE_KEY]) {
        existing = res[AVATAR_STORAGE_KEY];
        break;
      }
    } catch {
      // Try next storage area
    }
  }

  const settings = existing
    ? await loadStoredAvatarSettings()
    : await saveStoredAvatarSettings(DEFAULT_AVATAR_SETTINGS);
  await updateExtensionBadge(settings.enabled);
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

subscribeAvatarSettingsChanges((next) => {
  void updateExtensionBadge(next.enabled);
});
