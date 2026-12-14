/**
 * @fileoverview Manifest V3 service worker / background script for Shader Avatar.
 * Initializes default settings in extension storage and keeps the toolbar
 * action badge synchronized with avatar active state across Chrome & Safari.
 */

import { DEFAULT_AVATAR_SETTINGS } from "./lib/avatar-settings.js";
import {
  getWebExtApi,
  loadStoredAvatarSettingsWithMeta,
  saveStoredAvatarSettings,
  subscribeAvatarSettingsChanges,
  updateExtensionBadge,
} from "./lib/extension/webext-api.js";

const ext = getWebExtApi();

async function initDefaultsAndBadge() {
  if (!ext?.storage) return;
  const loaded = await loadStoredAvatarSettingsWithMeta();
  const settings = loaded.found
    ? loaded.settings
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
