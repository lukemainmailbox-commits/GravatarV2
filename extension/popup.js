/**
 * @fileoverview Popup controller for the Shader Avatar extension.
 * Runs a live WebGL2 Voice Orb / Singularity preview, syncs settings via
 * `chrome.storage` (falling back to `localStorage` in standalone preview),
 * queries active tab status, and supports portable JSON export/import.
 */

import { createAudioCaptureController } from "./lib/audio-capture.js";
import { createCameraCaptureController } from "./lib/camera-capture.js";
import { createAvatarEngine } from "./lib/avatar-engine.js";
import {
  DEFAULT_AVATAR_SETTINGS,
  mergeAvatarSettings,
  parseAvatarSettings,
  sanitizeAvatarSettings,
  serializeAvatarSettings,
} from "./lib/avatar-settings.js";

const STORAGE_KEY = "shaderAvatarSettings";
const ext = /** @type {any} */ (globalThis).chrome;

const el = {
  statusDot: /** @type {HTMLElement} */ (document.getElementById("status-dot")),
  enabledBtn: /** @type {HTMLButtonElement} */ (document.getElementById("enabled-btn")),
  errorBox: /** @type {HTMLElement} */ (document.getElementById("popup-error")),
  statusLine: /** @type {HTMLElement} */ (document.getElementById("popup-status")),
  canvas: /** @type {HTMLCanvasElement} */ (document.getElementById("preview-canvas")),
  previewFps: /** @type {HTMLElement} */ (document.getElementById("preview-fps")),
  resetViewBtn: /** @type {HTMLButtonElement} */ (document.getElementById("reset-view-btn")),
  testMicBtn: /** @type {HTMLButtonElement} */ (document.getElementById("test-mic-btn")),
  testCamBtn: /** @type {HTMLButtonElement} */ (document.getElementById("test-cam-btn")),
  motionBtn: /** @type {HTMLButtonElement} */ (document.getElementById("motion-btn")),
  interceptMode: /** @type {HTMLSelectElement} */ (document.getElementById("intercept-mode")),
  tabVoice: /** @type {HTMLButtonElement} */ (document.getElementById("tab-voice")),
  tabSingularity: /** @type {HTMLButtonElement} */ (document.getElementById("tab-singularity")),
  panelVoice: /** @type {HTMLElement} */ (document.getElementById("panel-voice")),
  panelSingularity: /** @type {HTMLElement} */ (document.getElementById("panel-singularity")),
  voicePalette: /** @type {HTMLSelectElement} */ (document.getElementById("voice-palette")),
  voiceFluid: /** @type {HTMLInputElement} */ (document.getElementById("voice-fluid")),
  voiceFluidVal: /** @type {HTMLElement} */ (document.getElementById("voice-fluid-val")),
  voiceGlow: /** @type {HTMLInputElement} */ (document.getElementById("voice-glow")),
  voiceGlowVal: /** @type {HTMLElement} */ (document.getElementById("voice-glow-val")),
  singPalette: /** @type {HTMLSelectElement} */ (document.getElementById("singularity-palette")),
  singSpin: /** @type {HTMLInputElement} */ (document.getElementById("singularity-spin")),
  singSpinVal: /** @type {HTMLElement} */ (document.getElementById("singularity-spin-val")),
  singGravity: /** @type {HTMLInputElement} */ (document.getElementById("singularity-gravity")),
  singGravityVal: /** @type {HTMLElement} */ (document.getElementById("singularity-gravity-val")),
  audioReactive: /** @type {HTMLInputElement} */ (document.getElementById("audio-reactive")),
  audioMode: /** @type {HTMLSelectElement} */ (document.getElementById("audio-mode")),
  audioGain: /** @type {HTMLInputElement} */ (document.getElementById("audio-gain")),
  audioGainVal: /** @type {HTMLElement} */ (document.getElementById("audio-gain-val")),
  audioReact: /** @type {HTMLInputElement} */ (document.getElementById("audio-react")),
  audioReactVal: /** @type {HTMLElement} */ (document.getElementById("audio-react-val")),
  camEnabled: /** @type {HTMLInputElement} */ (document.getElementById("cam-enabled")),
  camBlur: /** @type {HTMLInputElement} */ (document.getElementById("cam-blur")),
  camMirror: /** @type {HTMLInputElement} */ (document.getElementById("cam-mirror")),
  camBlend: /** @type {HTMLSelectElement} */ (document.getElementById("cam-blend")),
  camOpacity: /** @type {HTMLInputElement} */ (document.getElementById("cam-opacity")),
  camOpacityVal: /** @type {HTMLElement} */ (document.getElementById("cam-opacity-val")),
  outResolution: /** @type {HTMLSelectElement} */ (document.getElementById("out-resolution")),
  outFps: /** @type {HTMLSelectElement} */ (document.getElementById("out-fps")),
  exportBtn: /** @type {HTMLButtonElement} */ (document.getElementById("export-btn")),
  importBtn: /** @type {HTMLButtonElement} */ (document.getElementById("import-btn")),
  importFile: /** @type {HTMLInputElement} */ (document.getElementById("import-file")),
  resetDefaultsBtn: /** @type {HTMLButtonElement} */ (document.getElementById("reset-defaults-btn")),
  openOptionsBtn: /** @type {HTMLButtonElement} */ (document.getElementById("open-options-btn")),
};

function showError(msg) {
  if (!msg) {
    el.errorBox.hidden = true;
    el.errorBox.textContent = "";
    return;
  }
  el.errorBox.hidden = false;
  el.errorBox.textContent = msg;
}

function getChromeStorageArea() {
  if (!ext?.storage) return null;
  return ext.storage.sync ?? ext.storage.local ?? null;
}

async function loadStoredSettings() {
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
    // Ignore storage parse failure
  }
  return sanitizeAvatarSettings(DEFAULT_AVATAR_SETTINGS);
}

async function persistSettings(next) {
  const clean = sanitizeAvatarSettings(next);
  const area = getChromeStorageArea();
  if (area) {
    try {
      await area.set({ [STORAGE_KEY]: clean });
    } catch {
      // Ignore chrome.storage write failure
    }
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore localStorage quota failure
  }
  return clean;
}

let settings = sanitizeAvatarSettings(DEFAULT_AVATAR_SETTINGS);
/** @type {ReturnType<typeof createAvatarEngine> | null} */
let engine = null;

const audioCapture = createAudioCaptureController({
  onStateChange(state) {
    el.testMicBtn.setAttribute("aria-pressed", String(state.active));
    el.testMicBtn.textContent = state.active ? "Stop Mic Test" : "Test Mic";
    if (engine) {
      engine.setAudioReader(state.active ? () => audioCapture.readSamples() : null);
    }
  },
});

const cameraCapture = createCameraCaptureController({
  onStateChange(state) {
    el.testCamBtn.setAttribute("aria-pressed", String(state.active));
    el.testCamBtn.textContent = state.active ? "Stop Cam Test" : "Test Camera";
    if (engine) {
      const frame = state.active ? cameraCapture.getFrame() : null;
      engine.setCameraVideo(frame ? frame.video : null);
    }
  },
});

function syncRangeReadout(input, outEl, fmt, ariaFmt = fmt) {
  const v = Number(input.value);
  outEl.textContent = fmt(v);
  input.setAttribute("aria-valuetext", ariaFmt(v));
}

function syncUI() {
  el.statusDot.classList.toggle("active", settings.enabled);
  el.enabledBtn.setAttribute("aria-pressed", String(settings.enabled));
  el.enabledBtn.textContent = settings.enabled ? "Avatar On" : "Avatar Off";

  el.motionBtn.setAttribute("aria-pressed", String(settings.reducedMotion));
  el.motionBtn.textContent = settings.reducedMotion ? "Motion Reduced" : "Reduce Motion";

  el.interceptMode.value = settings.interceptMode;

  const isVoice = settings.shader === "voice";
  el.tabVoice.classList.toggle("active", isVoice);
  el.tabVoice.setAttribute("aria-selected", String(isVoice));
  el.tabVoice.tabIndex = isVoice ? 0 : -1;
  el.panelVoice.classList.toggle("hidden", !isVoice);
  el.panelVoice.hidden = !isVoice;

  el.tabSingularity.classList.toggle("active", !isVoice);
  el.tabSingularity.setAttribute("aria-selected", String(!isVoice));
  el.tabSingularity.tabIndex = !isVoice ? 0 : -1;
  el.panelSingularity.classList.toggle("hidden", isVoice);
  el.panelSingularity.hidden = isVoice;

  el.voicePalette.value = String(settings.voice.palette);
  el.voiceFluid.value = String(settings.voice.fluid);
  el.voiceGlow.value = String(settings.voice.glow);
  syncRangeReadout(el.voiceFluid, el.voiceFluidVal, (v) => v.toFixed(1));
  syncRangeReadout(el.voiceGlow, el.voiceGlowVal, (v) => v.toFixed(1));

  el.singPalette.value = String(settings.singularity.palette);
  el.singSpin.value = String(settings.singularity.spin);
  el.singGravity.value = String(settings.singularity.gravity);
  syncRangeReadout(el.singSpin, el.singSpinVal, (v) => v.toFixed(1));
  syncRangeReadout(el.singGravity, el.singGravityVal, (v) => v.toFixed(1));

  el.audioReactive.checked = settings.audio.reactive;
  el.audioMode.value = settings.audio.mode;
  el.audioGain.value = String(settings.audio.gain);
  el.audioReact.value = String(settings.audio.reactivity);
  syncRangeReadout(el.audioGain, el.audioGainVal, (v) => `${v.toFixed(1)}x`, (v) => `${v.toFixed(1)} times`);
  syncRangeReadout(el.audioReact, el.audioReactVal, (v) => v.toFixed(1));

  el.camEnabled.checked = settings.camera.enabled;
  el.camBlur.checked = settings.camera.blur;
  el.camMirror.checked = settings.camera.mirror;
  el.camBlend.value = String(settings.camera.blendMode);
  el.camOpacity.value = String(settings.camera.opacity);
  syncRangeReadout(
    el.camOpacity,
    el.camOpacityVal,
    (v) => `${Math.round(v * 100)}%`,
    (v) => `${Math.round(v * 100)} percent`
  );

  el.outResolution.value = settings.resolution;
  el.outFps.value = String(settings.fps);

  const shaderLabel = isVoice ? "Voice Orb" : "Singularity";
  el.canvas.setAttribute(
    "aria-label",
    `${shaderLabel} WebGL2 live preview. Drag or use arrow keys to orbit, scroll or plus/minus to zoom, R to reset.`
  );
}

async function applyPatch(patch) {
  settings = await persistSettings(mergeAvatarSettings(settings, patch));
  if (engine) {
    engine.setSettings(settings);
  }
  syncUI();
}

async function refreshTabStatus() {
  if (!ext?.tabs?.query || !ext?.tabs?.sendMessage) {
    el.statusLine.textContent = "Standalone preview — open on a call tab to inject avatar";
    return;
  }
  try {
    const tabs = await ext.tabs.query({ active: true, currentWindow: true });
    const tab = tabs?.[0];
    if (!tab?.id) {
      el.statusLine.textContent = "Ready for browser video calls";
      return;
    }
    const resp = await ext.tabs.sendMessage(tab.id, { type: "GET_TAB_STATUS" });
    const s = resp?.status;
    if (!s) {
      el.statusLine.textContent = "Bridge ready on this tab (awaiting call stream)";
    } else if (s.activeVideoSessions > 0 || s.activeAudioPipelines > 0) {
      const parts = [
        `Live in call (${s.shader === "voice" ? "Voice Orb" : "Singularity"})`,
        s.activeVideoSessions > 0 ? `${s.activeVideoSessions} video` : null,
        s.activeAudioPipelines > 0 ? `${s.activeAudioPipelines} audio` : null,
      ].filter(Boolean);
      el.statusLine.textContent = parts.join(" · ");
    } else {
      el.statusLine.textContent = s.enabled
        ? "Avatar armed on active tab — join a call to stream"
        : "Avatar paused on active tab";
    }
  } catch {
    el.statusLine.textContent = "Ready — open a video call tab to stream avatar";
  }
}

function bindEvents() {
  el.enabledBtn.addEventListener("click", () => {
    void applyPatch({ enabled: !settings.enabled });
  });

  el.motionBtn.addEventListener("click", () => {
    void applyPatch({ reducedMotion: !settings.reducedMotion });
  });

  el.interceptMode.addEventListener("change", () => {
    void applyPatch({ interceptMode: el.interceptMode.value });
  });

  function selectShader(shaderId) {
    void applyPatch({ shader: shaderId });
  }

  el.tabVoice.addEventListener("click", () => selectShader("voice"));
  el.tabSingularity.addEventListener("click", () => selectShader("singularity"));

  const tabs = [el.tabVoice, el.tabSingularity];
  tabs.forEach((tab, idx) => {
    tab.addEventListener("keydown", (e) => {
      let targetIdx = -1;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") targetIdx = (idx + 1) % tabs.length;
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") targetIdx = (idx - 1 + tabs.length) % tabs.length;
      else if (e.key === "Home") targetIdx = 0;
      else if (e.key === "End") targetIdx = tabs.length - 1;
      if (targetIdx !== -1) {
        e.preventDefault();
        tabs[targetIdx].focus();
        selectShader(/** @type {"voice" | "singularity"} */ (tabs[targetIdx].dataset.shader));
      }
    });
  });

  el.voicePalette.addEventListener("change", () => {
    void applyPatch({ voice: { palette: Number(el.voicePalette.value) } });
  });
  el.voiceFluid.addEventListener("input", () => {
    void applyPatch({ voice: { fluid: Number(el.voiceFluid.value) } });
  });
  el.voiceGlow.addEventListener("input", () => {
    void applyPatch({ voice: { glow: Number(el.voiceGlow.value) } });
  });

  el.singPalette.addEventListener("change", () => {
    void applyPatch({ singularity: { palette: Number(el.singPalette.value) } });
  });
  el.singSpin.addEventListener("input", () => {
    void applyPatch({ singularity: { spin: Number(el.singSpin.value) } });
  });
  el.singGravity.addEventListener("input", () => {
    void applyPatch({ singularity: { gravity: Number(el.singGravity.value) } });
  });

  el.audioReactive.addEventListener("change", () => {
    void applyPatch({ audio: { reactive: el.audioReactive.checked } });
  });
  el.audioMode.addEventListener("change", () => {
    void applyPatch({ audio: { mode: el.audioMode.value } });
  });
  el.audioGain.addEventListener("input", () => {
    void applyPatch({ audio: { gain: Number(el.audioGain.value) } });
  });
  el.audioReact.addEventListener("input", () => {
    void applyPatch({ audio: { reactivity: Number(el.audioReact.value) } });
  });

  el.camEnabled.addEventListener("change", () => {
    void applyPatch({ camera: { enabled: el.camEnabled.checked } });
  });
  el.camBlur.addEventListener("change", () => {
    void applyPatch({ camera: { blur: el.camBlur.checked } });
  });
  el.camMirror.addEventListener("change", () => {
    void applyPatch({ camera: { mirror: el.camMirror.checked } });
  });
  el.camBlend.addEventListener("change", () => {
    void applyPatch({ camera: { blendMode: Number(el.camBlend.value) } });
  });
  el.camOpacity.addEventListener("input", () => {
    void applyPatch({ camera: { opacity: Number(el.camOpacity.value) } });
  });

  el.outResolution.addEventListener("change", () => {
    void applyPatch({ resolution: el.outResolution.value });
  });
  el.outFps.addEventListener("change", () => {
    void applyPatch({ fps: Number(el.outFps.value) });
  });

  el.testMicBtn.addEventListener("click", async () => {
    showError("");
    if (audioCapture.getState().active) {
      await audioCapture.stop();
      return;
    }
    const res = await audioCapture.startMic();
    if (!res.ok) showError(res.error);
  });

  el.testCamBtn.addEventListener("click", async () => {
    showError("");
    if (cameraCapture.getState().active) {
      await cameraCapture.stop();
      return;
    }
    const res = await cameraCapture.startCamera();
    if (!res.ok) {
      showError(res.error);
    } else if (!settings.camera.enabled) {
      await applyPatch({ camera: { enabled: true } });
    }
  });

  el.resetViewBtn.addEventListener("click", () => {
    if (engine) engine.resetCamera();
  });

  // Preview canvas pointer/wheel/keyboard interaction
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  el.canvas.addEventListener("pointerdown", (e) => {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    el.canvas.setPointerCapture(e.pointerId);
  });
  el.canvas.addEventListener("pointermove", (e) => {
    if (!dragging || !engine) return;
    engine.orbitBy(e.clientX - lastX, e.clientY - lastY);
    lastX = e.clientX;
    lastY = e.clientY;
  });
  el.canvas.addEventListener("pointerup", (e) => {
    dragging = false;
    el.canvas.releasePointerCapture(e.pointerId);
  });
  el.canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (engine) engine.zoomBy(Math.exp(e.deltaY * 0.0012));
  }, { passive: false });
  el.canvas.addEventListener("keydown", (e) => {
    if (!engine) return;
    const step = e.shiftKey ? 28 : 12;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      engine.orbitBy(-step, 0);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      engine.orbitBy(step, 0);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      engine.orbitBy(0, -step);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      engine.orbitBy(0, step);
    } else if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      engine.zoomBy(0.9);
    } else if (e.key === "-" || e.key === "_") {
      e.preventDefault();
      engine.zoomBy(1.1);
    } else if (e.key.toLowerCase() === "r") {
      e.preventDefault();
      engine.resetCamera();
    }
  });

  // Portable profile export/import/reset
  el.exportBtn.addEventListener("click", () => {
    const json = serializeAvatarSettings(settings);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "shader-avatar-profile.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    el.statusLine.textContent = "Exported shader-avatar-profile.json";
  });

  el.importBtn.addEventListener("click", () => {
    el.importFile.click();
  });

  el.importFile.addEventListener("change", async () => {
    const file = el.importFile.files?.[0];
    el.importFile.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseAvatarSettings(text);
      if (!parsed.ok) {
        showError(parsed.error);
        return;
      }
      showError("");
      settings = await persistSettings(parsed.settings);
      if (engine) engine.setSettings(settings);
      syncUI();
      el.statusLine.textContent = "Imported avatar profile";
    } catch {
      showError("Failed to read profile JSON file.");
    }
  });

  el.resetDefaultsBtn.addEventListener("click", async () => {
    showError("");
    settings = await persistSettings(DEFAULT_AVATAR_SETTINGS);
    if (engine) {
      engine.setSettings(settings);
      engine.resetCamera();
    }
    syncUI();
    el.statusLine.textContent = "Reset avatar settings to defaults";
  });

  el.openOptionsBtn.addEventListener("click", () => {
    if (ext?.runtime?.openOptionsPage) {
      ext.runtime.openOptionsPage();
    } else {
      window.open("options.html", "_blank", "noopener");
    }
  });

  window.addEventListener("unload", () => {
    void audioCapture.destroy();
    void cameraCapture.destroy();
    if (engine) engine.dispose();
  });
}

async function init() {
  settings = await loadStoredSettings();
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    settings = mergeAvatarSettings(settings, { reducedMotion: true });
  }
  syncUI();
  bindEvents();

  try {
    engine = createAvatarEngine(el.canvas, {
      initialSettings: settings,
      autoSizeCanvas: false,
    });
    engine.setSize(el.canvas.width, el.canvas.height);
    engine.start();

    setInterval(() => {
      if (!engine) return;
      if (cameraCapture.getState().active) {
        const frame = cameraCapture.getFrame();
        engine.setCameraVideo(frame ? frame.video : null);
      }
      const stats = engine.getStats();
      el.previewFps.textContent = stats.fps > 0 ? `${stats.fps} FPS` : "-- FPS";
    }, 250);
  } catch (err) {
    const msg = err && typeof err === "object" && "message" in err ? String(err.message) : String(err);
    showError(`WebGL2 preview unavailable: ${msg}`);
  }

  void refreshTabStatus();
}

void init();
