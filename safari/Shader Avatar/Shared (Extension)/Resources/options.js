import {
  DEFAULT_AVATAR_SETTINGS,
  mergeAvatarSettings,
  parseAvatarSettings,
  sanitizeAvatarSettings,
  serializeAvatarSettings,
} from "./lib/avatar-settings.js";
import {
  loadStoredAvatarSettings,
  saveStoredAvatarSettings,
  subscribeAvatarSettingsChanges,
} from "./lib/extension/webext-api.js";

const errorEl = /** @type {HTMLElement} */ (document.getElementById("options-error"));
const statusEl = /** @type {HTMLElement} */ (document.getElementById("options-status"));
const grantMicBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById("grant-mic-btn"));
const grantCamBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById("grant-cam-btn"));
const optEnabled = /** @type {HTMLInputElement | null} */ (document.getElementById("options-enabled"));
const optCamEnabled = /** @type {HTMLInputElement | null} */ (document.getElementById("options-cam-enabled"));
const optShader = /** @type {HTMLSelectElement | null} */ (document.getElementById("options-shader"));
const optIntercept = /** @type {HTMLSelectElement | null} */ (document.getElementById("options-intercept-mode"));
const optAudioMode = /** @type {HTMLSelectElement | null} */ (document.getElementById("options-audio-mode"));
const exportBtn = /** @type {HTMLButtonElement} */ (document.getElementById("options-export-btn"));
const importBtn = /** @type {HTMLButtonElement} */ (document.getElementById("options-import-btn"));
const importFile = /** @type {HTMLInputElement} */ (document.getElementById("options-import-file"));
const resetBtn = /** @type {HTMLButtonElement} */ (document.getElementById("options-reset-btn"));

let settings = sanitizeAvatarSettings(DEFAULT_AVATAR_SETTINGS);

function showError(msg) {
  if (!msg) {
    errorEl.hidden = true;
    errorEl.textContent = "";
    return;
  }
  errorEl.hidden = false;
  errorEl.textContent = msg;
}

function syncOptionsUI() {
  if (optEnabled) optEnabled.checked = settings.enabled;
  if (optCamEnabled) optCamEnabled.checked = settings.camera.enabled;
  if (optShader) optShader.value = settings.shader;
  if (optIntercept) optIntercept.value = settings.interceptMode;
  if (optAudioMode) optAudioMode.value = settings.audio.mode;
}

async function patchOptions(patch) {
  settings = await saveStoredAvatarSettings(mergeAvatarSettings(settings, patch));
  syncOptionsUI();
}

async function requestMediaPermission(constraints, label) {
  showError("");
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
    showError(`${label} API is unavailable in this browser.`);
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    for (const track of stream.getTracks()) {
      track.stop();
    }
    statusEl.textContent = `${label} permission granted for extension previews.`;
  } catch (err) {
    const msg = err && typeof err === "object" && "message" in err ? String(err.message) : `${label} permission denied.`;
    showError(`${label} access failed: ${msg}`);
  }
}

grantMicBtn?.addEventListener("click", () => {
  void requestMediaPermission({ audio: true, video: false }, "Microphone");
});

grantCamBtn?.addEventListener("click", () => {
  void requestMediaPermission({ video: true, audio: false }, "Camera");
});

optEnabled?.addEventListener("change", () => {
  void patchOptions({ enabled: optEnabled.checked });
});
optCamEnabled?.addEventListener("change", () => {
  void patchOptions({ camera: { enabled: optCamEnabled.checked } });
});
optShader?.addEventListener("change", () => {
  void patchOptions({ shader: optShader.value });
});
optIntercept?.addEventListener("change", () => {
  void patchOptions({ interceptMode: optIntercept.value });
});
optAudioMode?.addEventListener("change", () => {
  void patchOptions({ audio: { mode: optAudioMode.value } });
});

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
  setTimeout(() => URL.revokeObjectURL(url), 1000);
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
    settings = await saveStoredAvatarSettings(parsed.settings);
    syncOptionsUI();
    statusEl.textContent = `Imported profile (${settings.shader === "voice" ? "Voice Orb" : "Singularity"}).`;
  } catch {
    showError("Failed to read profile JSON file.");
  }
});

resetBtn.addEventListener("click", async () => {
  if (typeof window.confirm === "function" && !window.confirm("Reset all Shader Avatar settings to defaults?")) {
    return;
  }
  showError("");
  settings = await saveStoredAvatarSettings(DEFAULT_AVATAR_SETTINGS);
  syncOptionsUI();
  statusEl.textContent = "Reset avatar settings to defaults.";
});

async function initOptions() {
  settings = await loadStoredAvatarSettings();
  syncOptionsUI();
  subscribeAvatarSettingsChanges((next) => {
    settings = next;
    syncOptionsUI();
  });
  if (window.location.hash === "#import") {
    importBtn.focus();
    statusEl.textContent = "Select a .json profile using Import JSON below.";
  } else if (window.location.hash === "#permissions") {
    grantMicBtn?.focus();
    statusEl.textContent = "Grant microphone or camera permission below, then reopen the toolbar popup.";
  }
}

void initOptions();
