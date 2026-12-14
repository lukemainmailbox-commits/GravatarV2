/**
 * @fileoverview Options page controller for Shader Avatar (Setup, Privacy & Profile management).
 * Syncs portable JSON profile import/export/reset across Chrome & Safari via
 * `./lib/webext-api.js`.
 */

import {
  DEFAULT_AVATAR_SETTINGS,
  parseAvatarSettings,
  serializeAvatarSettings,
} from "./lib/avatar-settings.js";
import {
  loadStoredAvatarSettings,
  saveStoredAvatarSettings,
} from "./lib/extension/webext-api.js";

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

exportBtn.addEventListener("click", async () => {
  showError("");
  const current = await loadStoredAvatarSettings();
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
    const saved = await saveStoredAvatarSettings(parsed.settings);
    statusEl.textContent = `Imported profile (${saved.shader === "voice" ? "Voice Orb" : "Singularity"}).`;
  } catch {
    showError("Failed to read profile JSON file.");
  }
});

resetBtn.addEventListener("click", async () => {
  showError("");
  await saveStoredAvatarSettings(DEFAULT_AVATAR_SETTINGS);
  statusEl.textContent = "Reset avatar settings to defaults.";
});
