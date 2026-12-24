import {
  DEFAULT_AVATAR_SETTINGS,
  mergeAvatarSettings,
  parseAvatarSettings,
  sanitizeAvatarSettings,
  serializeAvatarSettings,
} from "./lib/avatar-settings.js";
import {
  clearLlmApiKey,
  enableCustomCallSite,
  getWebExtApi,
  isBuiltInCallSiteOrigin,
  loadCustomCallSites,
  loadCustomShaderRecord,
  loadLlmConfig,
  loadStoredAvatarSettings,
  normalizeCallSiteOriginPattern,
  normalizeLlmOriginPattern,
  openExtensionOptions,
  removeCustomCallSite,
  requestCallSiteHostPermissions,
  requestLlmHostPermission,
  saveCustomShaderRecord,
  saveLlmConfig,
  saveStoredAvatarSettings,
  subscribeAvatarSettingsChanges,
} from "./lib/extension/webext-api.js";
import { bindLlmConfigForm } from "./lib/custom-shader-panel.js";
import { getSessionLlmUsage, testLlmConnection } from "./lib/llm/shader-llm-client.js";

const errorEl = /** @type {HTMLElement} */ (document.getElementById("options-error"));
const statusEl = /** @type {HTMLElement} */ (document.getElementById("options-status"));
const grantMicBtn =
  /** @type {HTMLButtonElement | null} */ (document.getElementById("grant-mic-btn"));
const grantCamBtn =
  /** @type {HTMLButtonElement | null} */ (document.getElementById("grant-cam-btn"));
const grantSiteAccessBtn =
  /** @type {HTMLButtonElement | null} */ (document.getElementById("grant-site-access-btn"));
const customSiteInputEl =
  /** @type {HTMLInputElement | null} */ (document.getElementById("custom-site-input"));
const addCustomSiteBtn =
  /** @type {HTMLButtonElement | null} */ (document.getElementById("add-custom-site-btn"));
const customSitesStatusEl =
  /** @type {HTMLElement | null} */ (document.getElementById("custom-sites-status"));
const customSitesListEl =
  /** @type {HTMLElement | null} */ (document.getElementById("custom-sites-list"));
const openPreviewBtn =
  /** @type {HTMLButtonElement | null} */ (document.getElementById("open-preview-btn"));
const optEnabled =
  /** @type {HTMLInputElement | null} */ (document.getElementById("options-enabled"));
const optPaused =
  /** @type {HTMLInputElement | null} */ (document.getElementById("options-paused"));
const optCamEnabled =
  /** @type {HTMLInputElement | null} */ (document.getElementById("options-cam-enabled"));
const optShader =
  /** @type {HTMLSelectElement | null} */ (document.getElementById("options-shader"));
const optIntercept =
  /** @type {HTMLSelectElement | null} */ (document.getElementById("options-intercept-mode"));
const optAudioMode =
  /** @type {HTMLSelectElement | null} */ (document.getElementById("options-audio-mode"));
const exportBtn = /** @type {HTMLButtonElement} */ (document.getElementById("options-export-btn"));
const importBtn = /** @type {HTMLButtonElement} */ (document.getElementById("options-import-btn"));
const importFile = /** @type {HTMLInputElement} */ (document.getElementById("options-import-file"));
const resetBtn = /** @type {HTMLButtonElement} */ (document.getElementById("options-reset-btn"));
const llmProviderEl =
  /** @type {HTMLSelectElement | null} */ (document.getElementById("llm-provider"));
const llmGuideEl =
  /** @type {HTMLElement | null} */ (document.getElementById("llm-provider-guide"));
const llmEndpointEl =
  /** @type {HTMLInputElement | null} */ (document.getElementById("llm-endpoint"));
const llmModelSelectEl =
  /** @type {HTMLSelectElement | null} */ (document.getElementById("llm-model-select"));
const llmModelCustomRowEl = document.getElementById("llm-model-custom-row");
const llmModelEl = /** @type {HTMLInputElement | null} */ (document.getElementById("llm-model"));
const llmApiKeyEl = /** @type {HTMLInputElement | null} */ (document.getElementById("llm-api-key"));
const llmSaveBtn =
  /** @type {HTMLButtonElement | null} */ (document.getElementById("llm-save-btn"));
const llmTestBtn =
  /** @type {HTMLButtonElement | null} */ (document.getElementById("llm-test-btn"));
const llmClearKeyBtn =
  /** @type {HTMLButtonElement | null} */ (document.getElementById("llm-clear-key-btn"));
const llmUsageEl = /** @type {HTMLElement | null} */ (document.getElementById("llm-usage-status"));
const llmLimitBannerEl =
  /** @type {HTMLElement | null} */ (document.getElementById("llm-rate-limit-banner"));
const llmStatusEl = /** @type {HTMLElement | null} */ (document.getElementById("llm-status"));

let settings = sanitizeAvatarSettings(DEFAULT_AVATAR_SETTINGS);
let customSitesBusy = false;
const llmForm = bindLlmConfigForm({
  providerEl: llmProviderEl,
  endpointEl: llmEndpointEl,
  modelSelectEl: llmModelSelectEl,
  modelCustomRowEl: llmModelCustomRowEl,
  modelEl: llmModelEl,
  apiKeyEl: llmApiKeyEl,
  guideEl: llmGuideEl,
  usageEl: llmUsageEl,
  limitBannerEl: llmLimitBannerEl,
});

function showError(msg) {
  const text = typeof msg === "string" ? msg.trim() : "";
  if (!text) {
    errorEl.hidden = true;
    errorEl.textContent = "";
    return;
  }
  errorEl.hidden = false;
  errorEl.textContent = text;
}

function syncOptionsUI() {
  if (optEnabled) optEnabled.checked = settings.enabled;
  if (optPaused) optPaused.checked = settings.paused;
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
    const msg = err && typeof err === "object" && "message" in err
      ? String(err.message)
      : `${label} permission denied.`;
    showError(`${label} access failed: ${msg}`);
  }
}

grantMicBtn?.addEventListener("click", () => {
  void requestMediaPermission({ audio: true, video: false }, "Microphone");
});

grantCamBtn?.addEventListener("click", () => {
  void requestMediaPermission({ video: true, audio: false }, "Camera");
});

function renderCustomSites(origins) {
  if (!customSitesListEl) return;
  const list = Array.isArray(origins) ? origins : [];
  const doc = customSitesListEl.ownerDocument ?? document;
  if (typeof customSitesListEl.replaceChildren === "function") {
    customSitesListEl.replaceChildren();
  } else {
    customSitesListEl.textContent = "";
  }
  for (const origin of list) {
    const item = doc.createElement("li");
    item.className = "custom-site-item";
    const label = doc.createElement("span");
    label.className = "custom-site-origin";
    label.textContent = origin;
    const removeBtn = doc.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "action-btn";
    removeBtn.textContent = "Remove";
    removeBtn.setAttribute("aria-label", `Remove ${origin}`);
    removeBtn.addEventListener("click", () => {
      if (customSitesBusy) return;
      customSitesBusy = true;
      removeBtn.disabled = true;
      showError("");
      void removeCustomCallSite(origin)
        .then((res) => {
          if (!res.ok) {
            showError(res.error || `Failed to remove ${origin}.`);
            return;
          }
          renderCustomSites(res.origins);
          if (customSitesStatusEl) {
            customSitesStatusEl.textContent = res.permissionRemoved
              ? `Removed ${origin} and revoked site access.`
              : `Removed ${origin} (host access preserved because it is still needed).`;
          }
        })
        .catch(() => {
          showError(`Failed to remove ${origin}.`);
        })
        .finally(() => {
          customSitesBusy = false;
          removeBtn.disabled = false;
        });
    });
    item.appendChild(label);
    item.appendChild(removeBtn);
    customSitesListEl.appendChild(item);
  }
}

addCustomSiteBtn?.addEventListener("click", () => {
  if (customSitesBusy) return;
  showError("");
  const raw = customSiteInputEl?.value ?? "";
  const norm = normalizeCallSiteOriginPattern(raw);
  if (!norm.ok) {
    showError(norm.error);
    return;
  }
  if (isBuiltInCallSiteOrigin(norm.originPattern)) {
    if (customSitesStatusEl) {
      customSitesStatusEl.textContent =
        `${norm.hostLabel} is already supported by default — no custom entry needed.`;
    }
    return;
  }
  customSitesBusy = true;
  if (addCustomSiteBtn) addCustomSiteBtn.disabled = true;
  // Call synchronously so permissions.request stays in the click gesture turn.
  const enablePromise = enableCustomCallSite(norm.originPattern);
  void enablePromise
    .then(async (res) => {
      if (!res.ok || !res.granted) {
        showError(res.error || `Site access denied for ${norm.hostLabel}.`);
        return;
      }
      if (customSiteInputEl) customSiteInputEl.value = "";
      const updated = await loadCustomCallSites();
      renderCustomSites(updated);
      if (customSitesStatusEl) {
        customSitesStatusEl.textContent = res.standalone
          ? `Added ${res.origin} locally.`
          : `Added ${res.origin} — reload open tabs on ${res.hostLabel} to activate.`;
      }
    })
    .catch(() => {
      showError(`Failed to enable ${norm.hostLabel}.`);
    })
    .finally(() => {
      customSitesBusy = false;
      if (addCustomSiteBtn) addCustomSiteBtn.disabled = false;
    });
});

grantSiteAccessBtn?.addEventListener("click", async () => {
  showError("");
  const perm = await requestCallSiteHostPermissions();
  if (!perm.ok) {
    showError(perm.error || "Call site access was not granted.");
    return;
  }
  statusEl.textContent = perm.standalone
    ? "Call site permissions are managed by the browser in standalone mode."
    : `Call site access granted (${perm.origins.join(", ")}).`;
});

openPreviewBtn?.addEventListener("click", () => {
  void openExtensionOptions("popup.html?standalone=1");
});

optEnabled?.addEventListener("change", () => {
  void patchOptions({ enabled: optEnabled.checked });
});
optPaused?.addEventListener("change", () => {
  void patchOptions({ paused: optPaused.checked });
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
  const [current, customRecord] = await Promise.all([
    loadStoredAvatarSettings(),
    loadCustomShaderRecord(),
  ]);
  const json = serializeAvatarSettings(current, { customGlsl: customRecord.glsl });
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
    if (parsed.customGlsl) {
      await saveCustomShaderRecord({
        glsl: parsed.customGlsl,
        previousGlsl: "",
        prompt: settings.custom.prompt,
        title: settings.custom.title,
        updatedAt: Date.now(),
        status: "ready",
      });
    }
    syncOptionsUI();
    const shaderLabel = settings.shader === "voice"
      ? "Voice Orb"
      : settings.shader === "singularity"
      ? "Singularity"
      : settings.shader === "horizon"
      ? "Sonic Horizon"
      : "Custom AI";
    statusEl.textContent = `Imported profile (${shaderLabel}).`;
  } catch {
    showError("Failed to read profile JSON file.");
  }
});

resetBtn.addEventListener("click", async () => {
  if (
    typeof window.confirm === "function" &&
    !window.confirm("Reset all Shader Avatar settings to defaults?")
  ) {
    return;
  }
  showError("");
  settings = await saveStoredAvatarSettings(DEFAULT_AVATAR_SETTINGS);
  syncOptionsUI();
  statusEl.textContent = "Reset avatar settings to defaults.";
});

llmSaveBtn?.addEventListener("click", async () => {
  showError("");
  const rawConfig = llmForm.readConfig();
  const norm = normalizeLlmOriginPattern(rawConfig.endpointUrl);
  if (!norm.ok) {
    showError(norm.error);
    return;
  }
  const perm = await requestLlmHostPermission(rawConfig.endpointUrl);
  await saveLlmConfig(rawConfig);
  if (!perm.ok) {
    showError(perm.error || "Host permission denied.");
    if (llmStatusEl) {
      llmStatusEl.textContent = "Saved config locally, but host access was not granted.";
    }
    return;
  }
  if (llmStatusEl) {
    llmStatusEl.textContent = perm.standalone
      ? "LLM settings saved locally."
      : `LLM settings saved and host access granted (${perm.origin}).`;
  }
});

llmTestBtn?.addEventListener("click", async () => {
  showError("");
  const rawConfig = llmForm.readConfig();
  const perm = await requestLlmHostPermission(rawConfig.endpointUrl);
  if (!perm.ok) {
    showError(perm.error || "Host permission is required to test this endpoint.");
    return;
  }
  const config = await saveLlmConfig(rawConfig);
  if (llmStatusEl) llmStatusEl.textContent = "Testing connection...";
  const ext = getWebExtApi();
  let res;
  if (ext?.runtime && typeof ext.runtime.sendMessage === "function") {
    try {
      res = await ext.runtime.sendMessage({ type: "TEST_LLM_CONNECTION", config });
    } catch {
      res = await testLlmConnection({ config });
    }
  } else {
    res = await testLlmConnection({ config });
  }
  if (res?.sessionUsage) {
    llmForm.syncUsage(res.sessionUsage);
  } else {
    llmForm.syncUsage(getSessionLlmUsage());
  }
  if (res?.ok) {
    if (llmStatusEl) llmStatusEl.textContent = res.message || "Connection verified.";
  } else {
    const errMsg = res?.error || "Connection test failed.";
    showError(errMsg);
    if (llmStatusEl) llmStatusEl.textContent = errMsg;
  }
});

llmClearKeyBtn?.addEventListener("click", async () => {
  showError("");
  await clearLlmApiKey();
  llmForm.clearApiKey();
  if (llmStatusEl) llmStatusEl.textContent = "Cleared stored API key from local storage.";
});

async function hydrateSessionUsage() {
  const ext = getWebExtApi();
  if (ext?.runtime && typeof ext.runtime.sendMessage === "function") {
    try {
      const resp = await ext.runtime.sendMessage({ type: "GET_LLM_SESSION_USAGE" });
      if (resp?.sessionUsage) {
        llmForm.syncUsage(resp.sessionUsage);
        return;
      }
    } catch {
      // Fall back to local in-memory snapshot
    }
  }
  llmForm.syncUsage(getSessionLlmUsage());
}

async function initOptions() {
  showError("");
  const [loadedSettings, loadedLlm, loadedCustomSites] = await Promise.all([
    loadStoredAvatarSettings(),
    loadLlmConfig(),
    loadCustomCallSites(),
  ]);
  settings = loadedSettings;
  syncOptionsUI();
  renderCustomSites(loadedCustomSites);
  llmForm.syncForm(loadedLlm);
  await hydrateSessionUsage();
  subscribeAvatarSettingsChanges((next) => {
    settings = next;
    syncOptionsUI();
  });
  if (window.location.hash === "#import") {
    importBtn.focus();
    statusEl.textContent = "Select a .json profile using Import JSON below.";
  } else if (window.location.hash === "#permissions") {
    grantMicBtn?.focus();
    statusEl.textContent =
      "Grant microphone or camera permission below, then reopen the toolbar popup.";
  } else if (window.location.hash === "#llm-setup") {
    llmProviderEl?.focus();
    statusEl.textContent =
      "Configure your LLM provider and grant host access below to generate Custom AI avatars.";
  } else if (window.location.hash === "#llm-model-select") {
    llmModelSelectEl?.focus();
    statusEl.textContent =
      "Switch to an alternate free, low-cost, or local model below to continue generating avatars.";
  }
}

void initOptions();
