/**
 * @fileoverview Options page controller for Shader Avatar (Setup, Privacy & Profile management).
 * Syncs portable JSON profile import/export/reset with `chrome.storage` (with
 * `localStorage` fallback for standalone testing).
 */

import {
  DEFAULT_AVATAR_SETTINGS,
  parseAvatarSettings,
  sanitizeAvatarSettings,
  serializeAvatarSettings,
} from "./lib/avatar-settings.js";

const STORAGE_KEY = "shaderAvatarSettings";
const ext = /** @type {any} */ (globalThis).chrome;

const errorEl = /** @type {HTMLElement} */ (document.getElementById("options-error"));
const statusEl = /** @type {HTMLElement} */ (document.getElementById("options-status"));
const exportBtn = /** @type {HTMLButtonElement} */ (document.getElementById("options-export-btn"));
const importBtn = /** @type {HTMLButtonElement} */ (document.getElementById("options-import-btn"));
const importFile = /** @type {HTMLInputElement} */ (document.getElementById("options-import-file"));
const resetBtn = /** @type {HTMLButtonElement} */ (document.getElementById("options-reset-btn"));

function showError(msg) {
  if (!msg) {
    errorEl.hidden = true;
    errorEl.textContent = "";
    return;
  }
  errorEl.hidden = false;
  errorEl.textContent = msg;
}

function getChromeStorageArea() {
  if (!ext?.storage) return null;
  return ext.storage.sync ?? ext.storage.local ?? null;
}

async function loadSettings() {
  const area = getChromeStorageArea();
  if (area) {
    try {
      const res = await area.get(STORAGE_KEY);
      if (res?.[STORAGE_KEY]) {
        return sanitizeAvatarSettings(res[STORAGE_KEY]);
      }
    } catch {
      // Fallback below
    }
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return sanitizeAvatarSettings(JSON.parse(raw));
    }
  } catch {
    // Ignore parse errors
  }
  return sanitizeAvatarSettings(DEFAULT_AVATAR_SETTINGS);
}

async function saveSettings(next) {
  const clean = sanitizeAvatarSettings(next);
  const area = getChromeStorageArea();
  if (area) {
    try {
      await area.set({ [STORAGE_KEY]: clean });
    } catch {
      // Ignore storage write error
    }
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore localStorage quota error
  }
  return clean;
}

exportBtn.addEventListener("click", async () => {
  showError("");
  const current = await loadSettings();
  const json = serializeAvatarSettings(current);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "shader-avatar-profile.json";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  statusEl.textContent = "Exported shader-avatar-profile.json";
});

importBtn.addEventListener("click", () => {
  importFile.click();
});

importFile.addEventListener("change", async () => {
  const file = importFile.files?.[0];
  importFile.value = "";
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = parseAvatarSettings(text);
    if (!parsed.ok) {
      showError(parsed.error);
      return;
    }
    showError("");
    const saved = await saveSettings(parsed.settings);
    statusEl.textContent = `Imported profile (${saved.shader === "voice" ? "Voice Orb" : "Singularity"}).`;
  } catch {
    showError("Failed to read profile JSON file.");
  }
});

resetBtn.addEventListener("click", async () => {
  showError("");
  await saveSettings(DEFAULT_AVATAR_SETTINGS);
  statusEl.textContent = "Reset avatar settings to defaults.";
});
