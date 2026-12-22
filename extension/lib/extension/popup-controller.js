import { AUDIO_TEX_WIDTH, packAudioTextureData } from "../audio-analysis.js";
import { createAudioCaptureController } from "../audio-capture.js";
import { createAvatarAudioPipeline } from "../avatar-audio-pipeline.js";
import { createCameraCaptureController } from "../camera-capture.js";
import { createAvatarEngine } from "../avatar-engine.js";
import {
  DEFAULT_AVATAR_SETTINGS,
  mergeAvatarSettings,
  parseAvatarSettings,
  sanitizeAvatarSettings,
  serializeAvatarSettings,
} from "../avatar-settings.js";
import {
  CUSTOM_SHADER_STORAGE_KEY,
  DEFAULT_CUSTOM_GEN_STATE,
  DEFAULT_CUSTOM_SHADER_RECORD,
  DEFAULT_LLM_CONFIG,
  getWebExtApi,
  loadCustomGenState,
  loadCustomShaderRecord,
  loadLlmConfig,
  loadStoredAvatarSettingsWithMeta,
  openExtensionOptions,
  queryActiveTabStatus,
  saveCustomGenState,
  saveCustomShaderRecord,
  saveStoredAvatarSettings,
  subscribeAvatarSettingsChanges,
  subscribeCustomGenStateChanges,
  subscribeCustomShaderChanges,
} from "./webext-api.js";
import { DEFAULT_CUSTOM_FRAGMENT_SHADER } from "../shaders/avatar-shaders.js";
import { MAX_CUSTOM_PROMPT_LENGTH } from "../shaders/custom-shader-validator.js";

/**
 * @typedef {import("../avatar-settings.js").AvatarSettings} AvatarSettings
 */

/**
 * Dependency-injected options for {@link createPopupController}.
 * @typedef {Object} PopupControllerDeps
 * @property {Document} [doc]
 * @property {Window & typeof globalThis} [win]
 * @property {any} [root]
 * @property {boolean} [isActionPopup]
 * @property {(msg: string) => boolean} [confirmFn]
 * @property {typeof createAvatarEngine} [engineFactory]
 * @property {typeof createAvatarAudioPipeline} [audioPipelineFactory]
 * @property {typeof createAudioCaptureController} [audioCaptureFactory]
 * @property {typeof createCameraCaptureController} [cameraCaptureFactory]
 * @property {MediaDevices | null} [mediaDevices]
 * @property {(fn: () => void, ms: number) => any} [setTimeoutFn]
 * @property {(id: any) => void} [clearTimeoutFn]
 * @property {(fn: () => void, ms: number) => any} [setIntervalFn]
 * @property {(id: any) => void} [clearIntervalFn]
 * @property {(blob: Blob) => string} [createObjectURL]
 * @property {(url: string) => void} [revokeObjectURL]
 * @property {(msg: any) => Promise<any>} [sendRuntimeMessage]
 */

/**
 * Populates a `<select>` device picker cleanly while preserving `selectedId`.
 * @param {HTMLSelectElement | null} selectEl
 * @param {MediaDeviceInfo[]} devices
 * @param {string} selectedId
 * @param {string} fallbackPrefix
 */
function populateDeviceSelect(selectEl, devices, selectedId, fallbackPrefix) {
  if (!selectEl) return;
  const list = Array.isArray(devices) ? devices : [];
  const doc = selectEl.ownerDocument ?? null;
  if (doc && typeof doc.createElement === "function" && typeof selectEl.appendChild === "function") {
    if (typeof selectEl.replaceChildren === "function") {
      selectEl.replaceChildren();
    } else {
      selectEl.textContent = "";
    }
    const defOpt = doc.createElement("option");
    defOpt.value = "";
    defOpt.textContent = "System Default";
    selectEl.appendChild(defOpt);
    list.forEach((dev, idx) => {
      if (!dev?.deviceId || dev.deviceId === "shader-avatar-cam" || dev.deviceId === "shader-avatar-mic") {
        return;
      }
      const opt = doc.createElement("option");
      opt.value = dev.deviceId;
      opt.textContent = dev.label || `${fallbackPrefix} ${idx + 1}`;
      selectEl.appendChild(opt);
    });
  }
  selectEl.value = selectedId || "";
}

/**
 * Checks whether a capture error message or Error object indicates permission denial.
 * @param {unknown} errOrMsg
 * @returns {boolean}
 */
function isPermissionError(errOrMsg) {
  if (!errOrMsg) return false;
  if (typeof errOrMsg === "string") {
    return /permission|denied|blocked|NotAllowedError/i.test(errOrMsg);
  }
  if (typeof errOrMsg === "object") {
    const name = /** @type {{ name?: string }} */ (errOrMsg).name ?? "";
    const msg = /** @type {{ message?: string }} */ (errOrMsg).message ?? "";
    return name === "NotAllowedError" || name === "PermissionDeniedError" || /permission|denied|blocked/i.test(msg);
  }
  return false;
}

/**
 * Creates the extension popup controller with optimistic local state,
 * debounced storage persistence, decoupled test camera/mic previews, and
 * full lifecycle cleanup on `pagehide`.
 *
 * @param {PopupControllerDeps} [deps={}]
 */
export function createPopupController(deps = {}) {
  const doc = deps.doc ?? document;
  const win = /** @type {any} */ (deps.win ?? window);
  const root = deps.root ?? win;
  const engineFactory = deps.engineFactory ?? createAvatarEngine;
  const audioPipelineFactory = deps.audioPipelineFactory ?? createAvatarAudioPipeline;
  const audioCaptureFactory = deps.audioCaptureFactory ?? createAudioCaptureController;
  const cameraCaptureFactory = deps.cameraCaptureFactory ?? createCameraCaptureController;
  const mediaDevices = deps.mediaDevices !== undefined
    ? deps.mediaDevices
    : (win?.navigator?.mediaDevices ?? null);
  const setTimeoutFn = deps.setTimeoutFn ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimeoutFn = deps.clearTimeoutFn ?? ((id) => clearTimeout(id));
  const setIntervalFn = deps.setIntervalFn ?? ((fn, ms) => setInterval(fn, ms));
  const clearIntervalFn = deps.clearIntervalFn ?? ((id) => clearInterval(id));
  const createObjectURL = deps.createObjectURL ?? ((blob) => URL.createObjectURL(blob));
  const revokeObjectURL = deps.revokeObjectURL ?? ((url) => URL.revokeObjectURL(url));
  const hasCustomConfirm = typeof deps.confirmFn === "function";
  const confirmFn = deps.confirmFn ??
    (typeof win?.confirm === "function" ? (msg) => win.confirm(msg) : () => true);

  const api = getWebExtApi(root);
  const sendRuntimeMessage = deps.sendRuntimeMessage ??
    ((msg) => (api?.runtime && typeof api.runtime.sendMessage === "function"
      ? api.runtime.sendMessage(msg)
      : Promise.resolve(null)));
  const isActionPopup = deps.isActionPopup ?? (
    Boolean(api?.runtime?.openOptionsPage) &&
    !String(win?.location?.search ?? "").includes("standalone")
  );

  const el = {
    statusDot: /** @type {HTMLElement} */ (doc.getElementById("status-dot")),
    beatDot: /** @type {HTMLElement | null} */ (doc.getElementById("beat-dot")),
    pauseBtn: /** @type {HTMLButtonElement | null} */ (doc.getElementById("pause-btn")),
    enabledBtn: /** @type {HTMLButtonElement} */ (doc.getElementById("enabled-btn")),
    errorBox: /** @type {HTMLElement} */ (doc.getElementById("popup-error")),
    errorText: /** @type {HTMLElement | null} */ (doc.getElementById("popup-error-text")),
    permissionSetupBtn: /** @type {HTMLButtonElement | null} */ (doc.getElementById("permission-setup-btn")),
    statusLine: /** @type {HTMLElement} */ (doc.getElementById("popup-status")),
    previewFrame: /** @type {HTMLElement | null} */ (doc.getElementById("preview-frame")),
    previewPausedBadge: /** @type {HTMLElement | null} */ (doc.getElementById("preview-paused-badge")),
    fsExitBtn: /** @type {HTMLButtonElement | null} */ (doc.getElementById("fs-exit-btn")),
    canvas: /** @type {HTMLCanvasElement} */ (doc.getElementById("preview-canvas")),
    previewFps: /** @type {HTMLElement} */ (doc.getElementById("preview-fps")),
    resetViewBtn: /** @type {HTMLButtonElement} */ (doc.getElementById("reset-view-btn")),
    testMicBtn: /** @type {HTMLButtonElement} */ (doc.getElementById("test-mic-btn")),
    testTabAudioBtn: /** @type {HTMLButtonElement | null} */ (doc.getElementById("test-tab-audio-btn")),
    testCamBtn: /** @type {HTMLButtonElement} */ (doc.getElementById("test-cam-btn")),
    motionBtn: /** @type {HTMLButtonElement} */ (doc.getElementById("motion-btn")),
    fullscreenBtn: /** @type {HTMLButtonElement | null} */ (doc.getElementById("fullscreen-btn")),
    interceptMode: /** @type {HTMLSelectElement} */ (doc.getElementById("intercept-mode")),
    tabVoice: /** @type {HTMLButtonElement} */ (doc.getElementById("tab-voice")),
    tabSingularity: /** @type {HTMLButtonElement} */ (doc.getElementById("tab-singularity")),
    tabHorizon: /** @type {HTMLButtonElement | null} */ (doc.getElementById("tab-horizon")),
    tabCustom: /** @type {HTMLButtonElement | null} */ (doc.getElementById("tab-custom")),
    panelVoice: /** @type {HTMLElement} */ (doc.getElementById("panel-voice")),
    panelSingularity: /** @type {HTMLElement} */ (doc.getElementById("panel-singularity")),
    panelHorizon: /** @type {HTMLElement | null} */ (doc.getElementById("panel-horizon")),
    panelCustom: /** @type {HTMLElement | null} */ (doc.getElementById("panel-custom")),
    customPrompt: /** @type {HTMLTextAreaElement | null} */ (doc.getElementById("custom-prompt")),
    customPromptCount: /** @type {HTMLElement | null} */ (doc.getElementById("custom-prompt-count")),
    customPresets: /** @type {HTMLElement | null} */ (doc.getElementById("custom-presets")),
    customGenerateBtn: /** @type {HTMLButtonElement | null} */ (doc.getElementById("custom-generate-btn")),
    customCancelBtn: /** @type {HTMLButtonElement | null} */ (doc.getElementById("custom-cancel-btn")),
    customRevertBtn: /** @type {HTMLButtonElement | null} */ (doc.getElementById("custom-revert-btn")),
    customGenStatus: /** @type {HTMLElement | null} */ (doc.getElementById("custom-gen-status")),
    customSetupLlmBtn: /** @type {HTMLButtonElement | null} */ (doc.getElementById("custom-setup-llm-btn")),
    customGlslEditor: /** @type {HTMLTextAreaElement | null} */ (doc.getElementById("custom-glsl-editor")),
    customApplyGlslBtn: /** @type {HTMLButtonElement | null} */ (doc.getElementById("custom-apply-glsl-btn")),
    customResetGlslBtn: /** @type {HTMLButtonElement | null} */ (doc.getElementById("custom-reset-glsl-btn")),
    voicePalette: /** @type {HTMLSelectElement} */ (doc.getElementById("voice-palette")),
    voiceFluid: /** @type {HTMLInputElement} */ (doc.getElementById("voice-fluid")),
    voiceFluidVal: /** @type {HTMLElement} */ (doc.getElementById("voice-fluid-val")),
    voiceGlow: /** @type {HTMLInputElement} */ (doc.getElementById("voice-glow")),
    voiceGlowVal: /** @type {HTMLElement} */ (doc.getElementById("voice-glow-val")),
    singPalette: /** @type {HTMLSelectElement} */ (doc.getElementById("singularity-palette")),
    singSpin: /** @type {HTMLInputElement} */ (doc.getElementById("singularity-spin")),
    singSpinVal: /** @type {HTMLElement} */ (doc.getElementById("singularity-spin-val")),
    singGravity: /** @type {HTMLInputElement} */ (doc.getElementById("singularity-gravity")),
    singGravityVal: /** @type {HTMLElement} */ (doc.getElementById("singularity-gravity-val")),
    horizonPalette: /** @type {HTMLSelectElement | null} */ (doc.getElementById("horizon-palette")),
    horizonSpeed: /** @type {HTMLInputElement | null} */ (doc.getElementById("horizon-speed")),
    horizonSpeedVal: /** @type {HTMLElement | null} */ (doc.getElementById("horizon-speed-val")),
    horizonPeaks: /** @type {HTMLInputElement | null} */ (doc.getElementById("horizon-peaks")),
    horizonPeaksVal: /** @type {HTMLElement | null} */ (doc.getElementById("horizon-peaks-val")),
    audioToggles: {
      voice: /** @type {HTMLInputElement | null} */ (doc.getElementById("voice-audio-toggle")),
      singularity: /** @type {HTMLInputElement | null} */ (doc.getElementById("singularity-audio-toggle")),
      horizon: /** @type {HTMLInputElement | null} */ (doc.getElementById("horizon-audio-toggle")),
      custom: /** @type {HTMLInputElement | null} */ (doc.getElementById("custom-audio-toggle")),
    },
    cameraToggles: {
      voice: /** @type {HTMLInputElement | null} */ (doc.getElementById("voice-camera-toggle")),
      singularity: /** @type {HTMLInputElement | null} */ (doc.getElementById("singularity-camera-toggle")),
      horizon: /** @type {HTMLInputElement | null} */ (doc.getElementById("horizon-camera-toggle")),
      custom: /** @type {HTMLInputElement | null} */ (doc.getElementById("custom-camera-toggle")),
    },
    audioReactive: /** @type {HTMLInputElement} */ (doc.getElementById("audio-reactive")),
    audioMode: /** @type {HTMLSelectElement} */ (doc.getElementById("audio-mode")),
    audioDevice: /** @type {HTMLSelectElement | null} */ (doc.getElementById("audio-device")),
    audioGain: /** @type {HTMLInputElement} */ (doc.getElementById("audio-gain")),
    audioGainVal: /** @type {HTMLElement} */ (doc.getElementById("audio-gain-val")),
    audioReact: /** @type {HTMLInputElement} */ (doc.getElementById("audio-react")),
    audioReactVal: /** @type {HTMLElement} */ (doc.getElementById("audio-react-val")),
    audioMeter: /** @type {HTMLCanvasElement | null} */ (doc.getElementById("audio-meter")),
    audioLevelMeter: /** @type {HTMLElement | null} */ (doc.getElementById("audio-level-meter")),
    audioLevelFill: /** @type {HTMLElement | null} */ (doc.getElementById("audio-level-fill")),
    audioHint: /** @type {HTMLElement | null} */ (doc.getElementById("audio-hint")),
    camEnabled: /** @type {HTMLInputElement} */ (doc.getElementById("cam-enabled")),
    camDevice: /** @type {HTMLSelectElement | null} */ (doc.getElementById("cam-device")),
    camBlur: /** @type {HTMLInputElement} */ (doc.getElementById("cam-blur")),
    camMirror: /** @type {HTMLInputElement} */ (doc.getElementById("cam-mirror")),
    camBlend: /** @type {HTMLSelectElement} */ (doc.getElementById("cam-blend")),
    camOpacity: /** @type {HTMLInputElement} */ (doc.getElementById("cam-opacity")),
    camOpacityVal: /** @type {HTMLElement} */ (doc.getElementById("cam-opacity-val")),
    camHint: /** @type {HTMLElement | null} */ (doc.getElementById("cam-hint")),
    outResolution: /** @type {HTMLSelectElement} */ (doc.getElementById("out-resolution")),
    outFps: /** @type {HTMLSelectElement} */ (doc.getElementById("out-fps")),
    shortcutsToggle: /** @type {HTMLInputElement | null} */ (doc.getElementById("shortcuts-toggle")),
    exportBtn: /** @type {HTMLButtonElement} */ (doc.getElementById("export-btn")),
    importBtn: /** @type {HTMLButtonElement} */ (doc.getElementById("import-btn")),
    importFile: /** @type {HTMLInputElement} */ (doc.getElementById("import-file")),
    resetDefaultsBtn: /** @type {HTMLButtonElement} */ (doc.getElementById("reset-defaults-btn")),
    openOptionsBtn: /** @type {HTMLButtonElement} */ (doc.getElementById("open-options-btn")),
  };

  let settings = sanitizeAvatarSettings(DEFAULT_AVATAR_SETTINGS);
  let customRecord = { ...DEFAULT_CUSTOM_SHADER_RECORD };
  let llmConfig = { ...DEFAULT_LLM_CONFIG };
  let genState = { ...DEFAULT_CUSTOM_GEN_STATE };
  let customPromptDraft = "";
  let promotedRequestId = "";
  /** @type {ReturnType<typeof createAvatarEngine> | null} */
  let engine = null;
  /** @type {ReturnType<typeof createAvatarAudioPipeline> | null} */
  let testAudioPipeline = null;
  let previewCameraActive = false;
  let saveDirty = false;
  let saveSeq = 0;
  /** @type {any} */
  let saveDebounceTimer = null;
  /** @type {any} */
  let statsIntervalId = null;
  /** @type {Set<any>} */
  const trackedTimeouts = new Set();
  /** @type {(() => void) | null} */
  let unsubStorage = null;
  /** @type {(() => void) | null} */
  let unsubCustomShader = null;
  /** @type {(() => void) | null} */
  let unsubGenState = null;
  /** @type {(() => void) | null} */
  let detachCamVideoListeners = null;
  /** @type {HTMLElement | null} */
  let previewVideoHost = null;
  let resetConfirmArmed = false;
  /** @type {any} */
  let resetConfirmTimer = null;
  let cleanedUp = false;
  const meterCtx = el.audioMeter && typeof el.audioMeter.getContext === "function"
    ? el.audioMeter.getContext("2d")
    : null;
  const audioTexBuf = new Uint8Array(AUDIO_TEX_WIDTH * 2);
  let tabAudioActive = false;

  const audioCapture = audioCaptureFactory({
    mediaDevices,
    onStateChange(state) {
      tabAudioActive = Boolean(state.active && state.mode === "tab");
      if (el.testTabAudioBtn) {
        el.testTabAudioBtn.setAttribute("aria-pressed", String(tabAudioActive));
        el.testTabAudioBtn.textContent = tabAudioActive ? "Stop Tab Audio" : "Device / Tab";
      }
      if (!tabAudioActive && (!testAudioPipeline || testAudioPipeline.isDisposed())) {
        if (engine) engine.setAudioReader(null);
        updateAudioLevelMeter(null);
        drawAudioMeter(null, false);
        updateBeatDot(0);
      }
    },
  });

  function isLiveAudioPreviewActive() {
    return Boolean(tabAudioActive || (testAudioPipeline && !testAudioPipeline.isDisposed()));
  }

  function isActiveShaderAudioReactive() {
    const activeShaderSettings = settings[settings.shader];
    return Boolean(settings.audio.reactive && (activeShaderSettings?.audioReactive ?? true));
  }

  function updateBeatDot(beatPulse) {
    if (!el.beatDot) return;
    const show = Boolean(
      !settings.reducedMotion &&
      isLiveAudioPreviewActive() &&
      isActiveShaderAudioReactive()
    );
    el.beatDot.classList.toggle("visible", show);
    if (!show || !el.beatDot.style) return;
    const pulse = Number.isFinite(beatPulse) ? Math.max(0, Math.min(1, beatPulse)) : 0;
    el.beatDot.style.opacity = String(0.25 + 0.75 * pulse);
    el.beatDot.style.transform = `scale(${1 + 0.55 * pulse})`;
  }

  function drawAudioMeter(samples, active) {
    if (!meterCtx || !el.audioMeter) return;
    const w = el.audioMeter.width || 140;
    const h = el.audioMeter.height || 24;
    meterCtx.clearRect(0, 0, w, h);

    if (!active || !samples) {
      meterCtx.fillStyle = "#1e293b";
      meterCtx.fillRect(4, h - 4, w - 8, 2);
      return;
    }

    packAudioTextureData(samples.freqData, samples.timeData, settings.audio.gain, true, audioTexBuf);
    const bars = 24;
    const barW = (w - 8) / bars;
    const usableBins = 220;
    for (let i = 0; i < bars; i++) {
      const binStart = Math.floor((i / bars) * usableBins);
      const binEnd = Math.max(binStart + 1, Math.floor(((i + 1) / bars) * usableBins));
      let sum = 0;
      for (let b = binStart; b < binEnd; b++) sum += audioTexBuf[b];
      const level = sum / ((binEnd - binStart) * 255);
      const barH = Math.max(2, Math.round(level * (h - 4)));
      const hue = 195 + (i / bars) * 125;
      meterCtx.fillStyle = `hsl(${hue}, 92%, ${48 + level * 20}%)`;
      meterCtx.fillRect(4 + i * barW, h - 2 - barH, Math.max(2, barW - 1.5), barH);
    }
  }

  function isFullscreenActive() {
    return Boolean(doc?.fullscreenElement || /** @type {any} */ (doc)?.webkitFullscreenElement);
  }

  function syncFullscreenUI() {
    const active = isFullscreenActive();
    el.fullscreenBtn?.setAttribute("aria-pressed", String(active));
    if (el.fsExitBtn) el.fsExitBtn.hidden = !active;
    if (engine) {
      if (active) {
        const w = el.previewFrame?.clientWidth || win?.innerWidth || el.canvas.width;
        const h = el.previewFrame?.clientHeight || win?.innerHeight || el.canvas.height;
        engine.setSize(w, h);
      } else {
        engine.setSize(el.canvas.width, el.canvas.height);
      }
    }
  }

  async function toggleFullscreen() {
    if (isActionPopup) {
      await openExtensionOptions("popup.html?standalone=1", root);
      return;
    }
    try {
      if (isFullscreenActive()) {
        if (typeof doc.exitFullscreen === "function") {
          await doc.exitFullscreen();
        } else if (typeof /** @type {any} */ (doc).webkitExitFullscreen === "function") {
          /** @type {any} */ (doc).webkitExitFullscreen();
        }
      } else if (el.previewFrame) {
        const frameAny = /** @type {any} */ (el.previewFrame);
        if (typeof frameAny.requestFullscreen === "function") {
          await frameAny.requestFullscreen();
        } else if (typeof frameAny.webkitRequestFullscreen === "function") {
          frameAny.webkitRequestFullscreen();
        }
      }
    } catch {
      // Ignore browser-rejected fullscreen attempts
    }
    syncFullscreenUI();
  }

  async function toggleTabAudio() {
    if (isActionPopup) {
      await openExtensionOptions("popup.html?standalone=1#tab-audio", root);
      return;
    }
    showError("");
    if (tabAudioActive) {
      await audioCapture.stop();
      return;
    }
    await stopTestAudio();
    const res = await audioCapture.startTab();
    if (!res.ok) {
      tabAudioActive = false;
      el.testTabAudioBtn?.setAttribute("aria-pressed", "false");
      if (el.testTabAudioBtn) el.testTabAudioBtn.textContent = "Device / Tab";
      showError(res.error || "Tab/system audio share was cancelled or blocked.");
      return;
    }
    if (engine) {
      engine.setAudioReader(() => audioCapture.readSamples());
    }
  }

  function isLlmConfigured(cfg) {
    if (!cfg || typeof cfg !== "object") return false;
    if (cfg.provider === "custom") {
      return Boolean(cfg.endpointUrl || cfg.model || cfg.apiKey);
    }
    return Boolean(typeof cfg.apiKey === "string" && cfg.apiKey.trim());
  }

  function deriveTitleFromPrompt(promptText) {
    const clean = typeof promptText === "string" ? promptText.trim().replace(/\s+/g, " ") : "";
    if (!clean) return "Custom Avatar";
    return clean.length > 48 ? `${clean.slice(0, 45)}...` : clean;
  }

  /**
   * Displays or clears the error banner, optionally exposing the full-tab
   * permission onboarding CTA when a popup `NotAllowedError` occurs.
   *
   * @param {string} msg
   * @param {{ offerPermissionSetup?: boolean }} [opts={}]
   */
  function showError(msg, opts = {}) {
    if (!el.errorBox) return;
    const text = typeof msg === "string" ? msg.trim() : "";
    if (!text) {
      el.errorBox.hidden = true;
      if (el.errorText) el.errorText.textContent = "";
      else el.errorBox.textContent = "";
      if (el.permissionSetupBtn) el.permissionSetupBtn.hidden = true;
      return;
    }
    el.errorBox.hidden = false;
    if (el.errorText) el.errorText.textContent = text;
    else el.errorBox.textContent = text;
    if (el.permissionSetupBtn) {
      el.permissionSetupBtn.hidden = !opts.offerPermissionSetup;
    }
    if (typeof el.errorBox.scrollIntoView === "function") {
      el.errorBox.scrollIntoView({ block: "nearest" });
    }
  }

  /**
   * Computes settings passed to the popup preview engine (keeping `Test Camera`
   * strictly local to the preview without mutating persisted `settings.camera.enabled`).
   * @returns {AvatarSettings}
   */
  function getPreviewEngineSettings() {
    if (!previewCameraActive || settings.camera.enabled) {
      return settings.enabled ? settings : { ...settings, enabled: true };
    }
    return {
      ...settings,
      enabled: true,
      camera: {
        ...settings.camera,
        enabled: true,
      },
    };
  }

  function syncEngineSettings() {
    if (engine) {
      engine.setSettings(getPreviewEngineSettings());
    }
  }

  function mountPreviewVideoElement(videoEl) {
    if (!videoEl || !doc?.body || typeof doc.createElement !== "function") return;
    try {
      if (!previewVideoHost || previewVideoHost.isConnected === false) {
        previewVideoHost = doc.createElement("div");
        previewVideoHost.setAttribute?.("aria-hidden", "true");
        if (previewVideoHost.style) {
          previewVideoHost.style.position = "fixed";
          previewVideoHost.style.left = "0px";
          previewVideoHost.style.top = "0px";
          previewVideoHost.style.width = "2px";
          previewVideoHost.style.height = "2px";
          previewVideoHost.style.opacity = "0.001";
          previewVideoHost.style.pointerEvents = "none";
          previewVideoHost.style.zIndex = "-1";
        }
        doc.body.appendChild(previewVideoHost);
      }
      if (videoEl.parentNode !== previewVideoHost && typeof previewVideoHost.appendChild === "function") {
        previewVideoHost.appendChild(videoEl);
      }
    } catch {
      // Ignore DOM mounting restrictions in minimal test mocks
    }
  }

  function bindCameraVideoReadyListeners(videoEl) {
    if (detachCamVideoListeners) {
      detachCamVideoListeners();
      detachCamVideoListeners = null;
    }
    if (!videoEl) return;
    mountPreviewVideoElement(videoEl);

    const tryBind = () => {
      if (!engine || !cameraCapture.getState().active) return;
      const frame = cameraCapture.getFrame();
      if (frame) {
        engine.setCameraVideo(frame.video);
      }
    };

    tryBind();

    if (typeof videoEl.addEventListener === "function") {
      videoEl.addEventListener("loadeddata", tryBind);
      videoEl.addEventListener("playing", tryBind);
      videoEl.addEventListener("canplay", tryBind);
      detachCamVideoListeners = () => {
        videoEl.removeEventListener?.("loadeddata", tryBind);
        videoEl.removeEventListener?.("playing", tryBind);
        videoEl.removeEventListener?.("canplay", tryBind);
      };
    }
  }

  const cameraCapture = cameraCaptureFactory({
    mediaDevices,
    onStateChange(state) {
      previewCameraActive = state.active;
      el.testCamBtn.setAttribute("aria-pressed", String(state.active));
      el.testCamBtn.textContent = state.active ? "Stop Cam Test" : "Test Camera";
      syncEngineSettings();
      if (!state.active) {
        if (detachCamVideoListeners) {
          detachCamVideoListeners();
          detachCamVideoListeners = null;
        }
        if (engine) engine.setCameraVideo(null);
      } else {
        const videoEl = /** @type {any} */ (cameraCapture).getVideoElement?.() ?? null;
        if (videoEl) {
          bindCameraVideoReadyListeners(videoEl);
        } else if (engine) {
          const frame = cameraCapture.getFrame();
          engine.setCameraVideo(frame ? frame.video : null);
        }
      }
    },
    onDevicesChange(devices) {
      populateDeviceSelect(el.camDevice, devices, settings.camera.deviceId, "Camera");
    },
  });

  function updateAudioLevelMeter(samples) {
    if (!el.audioLevelMeter && !el.audioLevelFill) return;
    let pct = 0;
    if (samples && samples.timeData && samples.timeData.length > 0 && isActiveShaderAudioReactive()) {
      let sq = 0;
      const td = samples.timeData;
      for (let i = 0; i < td.length; i++) {
        const c = (td[i] - 128) / 128;
        sq += c * c;
      }
      const rms = Math.sqrt(sq / td.length);
      pct = Math.max(0, Math.min(100, Math.round(rms * settings.audio.gain * 220)));
    }
    el.audioLevelMeter?.setAttribute("aria-valuenow", String(pct));
    if (el.audioLevelFill?.style) {
      el.audioLevelFill.style.width = `${pct}%`;
    }
  }

  function syncAudioHints() {
    if (!el.audioHint) return;
    if (testAudioPipeline && !testAudioPipeline.isDisposed() && !settings.audio.reactive) {
      el.audioHint.hidden = false;
      el.audioHint.textContent = "Audio Reactive Shader is off — enable it above to animate the preview.";
    } else if (testAudioPipeline && !testAudioPipeline.isDisposed() && settings.audio.mode === "mute") {
      el.audioHint.hidden = false;
      el.audioHint.textContent = "Mic Mode is Mute (Standby) — outgoing audio is silenced and orb dims.";
    } else {
      el.audioHint.hidden = true;
      el.audioHint.textContent = "";
    }
  }

  async function stopTestAudio() {
    const prev = testAudioPipeline;
    testAudioPipeline = null;
    if (engine) engine.setAudioReader(null);
    el.testMicBtn.setAttribute("aria-pressed", "false");
    el.testMicBtn.textContent = "Test Mic";
    updateAudioLevelMeter(null);
    syncAudioHints();
    if (prev && !prev.isDisposed()) {
      await prev.dispose();
    }
  }

  async function startTestAudio() {
    if (!mediaDevices || typeof mediaDevices.getUserMedia !== "function") {
      showError("Audio input not supported in this browser.");
      return;
    }
    if (tabAudioActive) {
      await audioCapture.stop();
    }
    await stopTestAudio();
    const deviceId = settings.audio.deviceId;
    /** @type {MediaTrackConstraints} */
    const baseAudio = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    };
    if (deviceId) {
      baseAudio.deviceId = { exact: deviceId };
    }
    try {
      let stream;
      try {
        stream = await mediaDevices.getUserMedia({ audio: baseAudio, video: false });
      } catch (err) {
        if (err && typeof err === "object" && "name" in err && err.name === "OverconstrainedError") {
          stream = await mediaDevices.getUserMedia({ audio: true, video: false });
        } else {
          throw err;
        }
      }
      const tracks = typeof stream.getAudioTracks === "function" ? stream.getAudioTracks() : [];
      if (tracks.length === 0) {
        for (const t of stream.getTracks()) t.stop();
        showError("No microphone audio track available.");
        return;
      }
      testAudioPipeline = audioPipelineFactory(stream, {
        mode: settings.audio.mode,
        ownsInputTracks: true,
        eventTarget: win,
        onDispose() {
          if (testAudioPipeline && testAudioPipeline.isDisposed()) {
            testAudioPipeline = null;
            if (engine) engine.setAudioReader(null);
            el.testMicBtn.setAttribute("aria-pressed", "false");
            el.testMicBtn.textContent = "Test Mic";
            updateAudioLevelMeter(null);
            syncAudioHints();
          }
        },
      });
      el.testMicBtn.setAttribute("aria-pressed", "true");
      el.testMicBtn.textContent = "Stop Mic Test";
      if (engine) {
        engine.setAudioReader(() => (testAudioPipeline ? testAudioPipeline.readSamples() : null));
      }
      syncAudioHints();
      await refreshAudioDevices();
    } catch (err) {
      const denied = isPermissionError(err);
      const msg = denied
        ? "Microphone permission denied or blocked in popup."
        : (err && typeof err === "object" && "message" in err ? String(err.message) : "Microphone test failed.");
      showError(msg, { offerPermissionSetup: denied });
    }
  }

  async function refreshAudioDevices() {
    if (!mediaDevices || typeof mediaDevices.enumerateDevices !== "function") return;
    try {
      const all = await mediaDevices.enumerateDevices();
      const audioInputs = all.filter((d) => d.kind === "audioinput");
      populateDeviceSelect(el.audioDevice, audioInputs, settings.audio.deviceId, "Microphone");
      const videoInputs = all.filter((d) => d.kind === "videoinput");
      populateDeviceSelect(el.camDevice, videoInputs, settings.camera.deviceId, "Camera");
    } catch {
      // Ignore enumerateDevices failures before permissions are granted
    }
  }

  function syncRangeReadout(input, outEl, fmt, ariaFmt = fmt) {
    if (!input || !outEl) return;
    const v = Number(input.value);
    outEl.textContent = fmt(v);
    input.setAttribute("aria-valuetext", ariaFmt(v));
  }

  function setControlDisabled(control, disabled) {
    if (!control) return;
    control.disabled = disabled;
    control.classList?.toggle("is-disabled", disabled);
  }

  function syncUI() {
    el.statusDot.classList.toggle("active", settings.enabled);
    el.enabledBtn.setAttribute("aria-pressed", String(settings.enabled));
    el.enabledBtn.textContent = settings.enabled ? "Avatar On" : "Avatar Off";
    el.pauseBtn?.setAttribute("aria-pressed", String(settings.paused));
    if (el.pauseBtn) {
      el.pauseBtn.textContent = settings.paused ? "Resume" : "Pause";
    }
    el.previewFrame?.classList?.toggle("is-paused", !settings.enabled);
    if (el.previewPausedBadge) {
      el.previewPausedBadge.hidden = settings.enabled && !settings.paused;
    }

    el.motionBtn.setAttribute("aria-pressed", String(settings.reducedMotion));
    el.motionBtn.textContent = settings.reducedMotion ? "Motion Reduced" : "Reduce Motion";

    el.interceptMode.value = settings.interceptMode;

    const isVoice = settings.shader === "voice";
    const isSing = settings.shader === "singularity";
    const isHorizon = settings.shader === "horizon";
    const isCustom = settings.shader === "custom";

    el.tabVoice.classList.toggle("active", isVoice);
    el.tabVoice.setAttribute("aria-selected", String(isVoice));
    el.tabVoice.tabIndex = isVoice ? 0 : -1;
    el.panelVoice.classList.toggle("hidden", !isVoice);
    el.panelVoice.hidden = !isVoice;

    el.tabSingularity.classList.toggle("active", isSing);
    el.tabSingularity.setAttribute("aria-selected", String(isSing));
    el.tabSingularity.tabIndex = isSing ? 0 : -1;
    el.panelSingularity.classList.toggle("hidden", !isSing);
    el.panelSingularity.hidden = !isSing;

    if (el.tabHorizon && el.panelHorizon) {
      el.tabHorizon.classList.toggle("active", isHorizon);
      el.tabHorizon.setAttribute("aria-selected", String(isHorizon));
      el.tabHorizon.tabIndex = isHorizon ? 0 : -1;
      el.panelHorizon.classList.toggle("hidden", !isHorizon);
      el.panelHorizon.hidden = !isHorizon;
    }

    if (el.tabCustom && el.panelCustom) {
      el.tabCustom.classList.toggle("active", isCustom);
      el.tabCustom.setAttribute("aria-selected", String(isCustom));
      el.tabCustom.tabIndex = isCustom ? 0 : -1;
      el.panelCustom.classList.toggle("hidden", !isCustom);
      el.panelCustom.hidden = !isCustom;
    }

    if (el.customPrompt) {
      if (doc.activeElement !== el.customPrompt && el.customPrompt.value !== customPromptDraft) {
        el.customPrompt.value = customPromptDraft;
      }
      if (el.customPromptCount) {
        el.customPromptCount.textContent = `${customPromptDraft.length}/${MAX_CUSTOM_PROMPT_LENGTH}`;
      }
    }

    const isBusy = genState.status === "generating" || genState.status === "repairing";
    if (el.customGenerateBtn) {
      el.customGenerateBtn.disabled = isBusy;
      el.customGenerateBtn.textContent = genState.status === "repairing"
        ? "Repairing..."
        : genState.status === "generating"
        ? "Generating..."
        : "Generate Avatar";
    }
    if (el.customCancelBtn) {
      el.customCancelBtn.hidden = !isBusy;
    }
    if (el.customRevertBtn) {
      el.customRevertBtn.hidden = !customRecord.previousGlsl || isBusy;
    }
    if (el.customSetupLlmBtn) {
      el.customSetupLlmBtn.hidden = isLlmConfigured(llmConfig);
    }
    if (el.customGenStatus) {
      if (genState.status === "generating") {
        el.customGenStatus.textContent = "Generating GLSL shader via LLM...";
      } else if (genState.status === "repairing") {
        el.customGenStatus.textContent = "Repairing GLSL compile errors...";
      } else if (genState.status === "error" && genState.error) {
        el.customGenStatus.textContent = genState.error;
      } else if (customRecord.glsl) {
        el.customGenStatus.textContent = "Custom AI shader active.";
      } else {
        el.customGenStatus.textContent = isLlmConfigured(llmConfig)
          ? "Using starter crystal shader. Describe an avatar above and click Generate Avatar."
          : "Configure an LLM provider in Setup & Privacy to generate custom avatars.";
      }
    }
    if (el.customGlslEditor && doc.activeElement !== el.customGlslEditor) {
      el.customGlslEditor.value = customRecord.glsl || DEFAULT_CUSTOM_FRAGMENT_SHADER;
    }

    el.voicePalette.value = String(settings.voice.palette);
    el.voiceFluid.value = String(settings.voice.fluid);
    el.voiceGlow.value = String(settings.voice.glow);
    syncRangeReadout(el.voiceFluid, el.voiceFluidVal, (v) => v.toFixed(2));
    syncRangeReadout(el.voiceGlow, el.voiceGlowVal, (v) => v.toFixed(2));

    el.singPalette.value = String(settings.singularity.palette);
    el.singSpin.value = String(settings.singularity.spin);
    el.singGravity.value = String(settings.singularity.gravity);
    syncRangeReadout(el.singSpin, el.singSpinVal, (v) => v.toFixed(2));
    syncRangeReadout(el.singGravity, el.singGravityVal, (v) => v.toFixed(2));

    if (el.horizonPalette) el.horizonPalette.value = String(settings.horizon.palette);
    if (el.horizonSpeed) {
      el.horizonSpeed.value = String(settings.horizon.speed);
      syncRangeReadout(el.horizonSpeed, el.horizonSpeedVal, (v) => v.toFixed(2));
    }
    if (el.horizonPeaks) {
      el.horizonPeaks.value = String(settings.horizon.peaks);
      syncRangeReadout(el.horizonPeaks, el.horizonPeaksVal, (v) => v.toFixed(2));
    }

    for (const shaderId of ["voice", "singularity", "horizon", "custom"]) {
      const aEl = el.audioToggles[shaderId];
      if (aEl) aEl.checked = settings[shaderId].audioReactive;
      const cEl = el.cameraToggles[shaderId];
      if (cEl) cEl.checked = settings[shaderId].cameraEnabled;
    }

    el.audioReactive.checked = settings.audio.reactive;
    el.audioMode.value = settings.audio.mode;
    if (el.audioDevice) el.audioDevice.value = settings.audio.deviceId;
    el.audioGain.value = String(settings.audio.gain);
    el.audioReact.value = String(settings.audio.reactivity);
    syncRangeReadout(el.audioGain, el.audioGainVal, (v) => `${v.toFixed(2)}x`, (v) => `${v.toFixed(2)} times`);
    syncRangeReadout(el.audioReact, el.audioReactVal, (v) => v.toFixed(2));

    const audioControlsDisabled = !settings.audio.reactive;
    setControlDisabled(el.audioGain, audioControlsDisabled);
    setControlDisabled(el.audioReact, audioControlsDisabled);

    el.camEnabled.checked = settings.camera.enabled;
    if (el.camDevice) el.camDevice.value = settings.camera.deviceId;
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

    const camControlsDisabled = !settings.camera.enabled && !previewCameraActive;
    setControlDisabled(el.camDevice, !settings.camera.enabled);
    setControlDisabled(el.camBlur, camControlsDisabled);
    setControlDisabled(el.camMirror, camControlsDisabled);
    setControlDisabled(el.camBlend, camControlsDisabled);
    setControlDisabled(el.camOpacity, camControlsDisabled);
    if (el.camHint) {
      el.camHint.hidden = !camControlsDisabled;
      el.camHint.textContent = camControlsDisabled
        ? "Enable Camera (or Test Camera above) to adjust blur, mirror, and blend."
        : "";
    }

    el.outResolution.value = settings.resolution;
    el.outFps.value = String(settings.fps);
    if (el.shortcutsToggle) el.shortcutsToggle.checked = settings.shortcutsEnabled;

    const shaderLabel = formatShaderLabel(settings.shader);
    el.canvas.setAttribute(
      "aria-label",
      `${shaderLabel} WebGL2 live preview. Drag or use arrow keys to orbit, scroll or plus/minus to zoom, double-click or R to reset.`
    );

    if (engine) {
      updateBeatDot(engine.getStats().beatPulse);
    }
    syncAudioHints();
  }

  function formatShaderLabel(shaderId) {
    if (shaderId === "singularity") return "Singularity";
    if (shaderId === "horizon") return "Sonic Horizon";
    if (shaderId === "custom") return "Custom AI";
    return "Voice Orb";
  }

  async function compileAndPromoteCandidate(candidateGlsl, promptText, requestId, attempt = 0) {
    if (!candidateGlsl || !engine) {
      return { ok: false, error: "WebGL2 preview engine is unavailable." };
    }

    const compileRes = typeof engine.setCustomShader === "function"
      ? engine.setCustomShader(candidateGlsl)
      : { ok: true, error: null };

    if (compileRes.ok) {
      promotedRequestId = requestId;
      const compiledGlsl = typeof engine.getCustomShader === "function"
        ? engine.getCustomShader()
        : candidateGlsl;
      const prevGlsl = customRecord.glsl && customRecord.glsl !== compiledGlsl
        ? customRecord.glsl
        : customRecord.previousGlsl;
      const title = deriveTitleFromPrompt(promptText);
      const now = Date.now();
      customRecord = await saveCustomShaderRecord(
        {
          glsl: compiledGlsl,
          previousGlsl: prevGlsl,
          prompt: promptText,
          title,
          updatedAt: now,
          status: "ready",
        },
        root
      );
      genState = await saveCustomGenState(
        {
          status: "idle",
          requestId: "",
          attempt: 0,
          error: "",
          candidateGlsl: "",
          prompt: promptText,
        },
        root
      );
      await applyPatch({
        shader: "custom",
        custom: { prompt: promptText, title, updatedAt: now },
      });
      showError("");
      if (el.customGenStatus) {
        el.customGenStatus.textContent = "Custom shader compiled and applied live!";
      }
      return { ok: true };
    }

    const compilerError = compileRes.error || "WebGL2 GLSL compilation failed.";
    if (attempt < 2) {
      genState = {
        ...genState,
        status: "repairing",
        attempt: attempt + 1,
        error: compilerError,
      };
      syncUI();
      if (el.customGenStatus) {
        el.customGenStatus.textContent = `Shader compile error — repairing (${attempt + 1}/2)...`;
      }
      const repairResp = await sendRuntimeMessage({
        type: "REPAIR_CUSTOM_SHADER",
        requestId: `${requestId}-r${attempt + 1}`,
        prompt: promptText,
        brokenGlsl: candidateGlsl,
        compilerError,
        attempt: attempt + 1,
      });
      if (cleanedUp) {
        return { ok: false, error: compilerError };
      }
      if (repairResp?.ok && repairResp.glsl) {
        return await compileAndPromoteCandidate(repairResp.glsl, promptText, requestId, attempt + 1);
      }
      const repairErr = repairResp?.error || compilerError;
      if (typeof engine.setCustomShader === "function") {
        engine.setCustomShader(customRecord.glsl || DEFAULT_CUSTOM_FRAGMENT_SHADER);
      }
      genState = await saveCustomGenState(
        {
          status: "error",
          requestId,
          attempt: attempt + 1,
          error: repairErr,
          candidateGlsl: "",
          prompt: promptText,
        },
        root
      );
      showError(repairErr);
      syncUI();
      return { ok: false, error: repairErr };
    }

    if (typeof engine.setCustomShader === "function") {
      engine.setCustomShader(customRecord.glsl || DEFAULT_CUSTOM_FRAGMENT_SHADER);
    }
    const hardFailMsg = `Shader failed to compile after 2 repair attempts: ${compilerError}`;
    genState = await saveCustomGenState(
      {
        status: "error",
        requestId,
        attempt,
        error: hardFailMsg,
        candidateGlsl: "",
        prompt: promptText,
      },
      root
    );
    showError(hardFailMsg);
    syncUI();
    return { ok: false, error: hardFailMsg };
  }

  async function refreshTabStatus() {
    const res = await queryActiveTabStatus(root);
    if (!res.available) {
      if (res.reason === "not-injected") {
        el.statusLine.textContent = "Not injected on this tab — reload call tab or check site access";
      } else {
        el.statusLine.textContent = "Standalone preview — open on a call tab to inject avatar";
      }
      return;
    }
    const s = res.status;
    if (!s) {
      el.statusLine.textContent = "Bridge ready on this tab (awaiting call stream)";
      return;
    }
    if (s.lastShaderError) {
      el.statusLine.textContent = `Shader notice: ${s.lastShaderError}`;
      return;
    }
    if (s.lastCameraError) {
      el.statusLine.textContent = `Camera notice: ${s.lastCameraError}`;
      return;
    }
    if (s.lastAudioError) {
      el.statusLine.textContent = `Audio notice: ${s.lastAudioError}`;
      return;
    }
    if (s.audioWarning) {
      el.statusLine.textContent = s.audioWarning;
      return;
    }
    if (s.activeVideoSessions > 0 || s.activeAudioPipelines > 0) {
      if (!s.enabled || s.videoPassthroughActive) {
        el.statusLine.textContent = "Avatar off — passing through real camera/mic";
        return;
      }
      const parts = [
        `Live in call (${formatShaderLabel(s.shader)})`,
        s.activeVideoSessions > 0 ? `${s.activeVideoSessions} video` : null,
        s.activeAudioPipelines > 0 ? `${s.activeAudioPipelines} audio` : null,
        s.cameraLayerRunning ? "cam on" : null,
      ].filter(Boolean);
      el.statusLine.textContent = parts.join(" · ");
    } else {
      el.statusLine.textContent = s.enabled
        ? "Avatar armed on active tab — join a call to stream"
        : "Avatar paused on active tab";
    }
  }

  async function flushPendingSave() {
    if (saveDebounceTimer !== null) {
      clearTimeoutFn(saveDebounceTimer);
      saveDebounceTimer = null;
    }
    if (!saveDirty) return settings;
    saveDirty = false;
    const seq = ++saveSeq;
    const snapshot = sanitizeAvatarSettings(settings);
    const saved = await saveStoredAvatarSettings(snapshot, root);
    if (seq === saveSeq && !saveDirty) {
      settings = saved;
      syncEngineSettings();
      syncUI();
      await refreshTabStatus();
    }
    return saved;
  }

  /**
   * Applies a settings patch optimistically to local state, preview engine, and UI,
   * and either trailing-debounces storage persistence (for rapid slider drags) or
   * writes immediately.
   *
   * @param {unknown} patch
   * @param {{ debounceMs?: number }} [opts={}]
   * @returns {Promise<AvatarSettings>}
   */
  function applyPatch(patch, opts = {}) {
    settings = mergeAvatarSettings(settings, patch);
    saveDirty = true;
    if (testAudioPipeline && !testAudioPipeline.isDisposed()) {
      testAudioPipeline.setMode(settings.audio.mode);
    }
    syncEngineSettings();
    syncUI();

    const debounceMs = opts.debounceMs ?? 0;
    if (debounceMs > 0) {
      if (saveDebounceTimer !== null) {
        clearTimeoutFn(saveDebounceTimer);
      }
      saveDebounceTimer = setTimeoutFn(() => {
        saveDebounceTimer = null;
        void flushPendingSave();
      }, debounceMs);
      return Promise.resolve(settings);
    }
    return flushPendingSave();
  }

  function scheduleTrackedTimeout(fn, ms) {
    const id = setTimeoutFn(() => {
      trackedTimeouts.delete(id);
      fn();
    }, ms);
    trackedTimeouts.add(id);
    return id;
  }

  function disarmResetConfirm() {
    resetConfirmArmed = false;
    if (resetConfirmTimer !== null) {
      clearTimeoutFn(resetConfirmTimer);
      trackedTimeouts.delete(resetConfirmTimer);
      resetConfirmTimer = null;
    }
    if (el.resetDefaultsBtn) {
      el.resetDefaultsBtn.textContent = "Reset Defaults";
    }
  }

  function handleWindowKeydown(e) {
    if (!settings.shortcutsEnabled) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = String(e.target?.tagName ?? "").toUpperCase();
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
    const key = String(e.key ?? "");
    const lower = key.toLowerCase();
    if (key === "1") {
      void applyPatch({ shader: "voice" });
    } else if (key === "2") {
      void applyPatch({ shader: "singularity" });
    } else if (key === "3") {
      void applyPatch({ shader: "horizon" });
    } else if (key === "4") {
      void applyPatch({ shader: "custom" });
    } else if (lower === "p") {
      e.preventDefault?.();
      void applyPatch({ paused: !settings.paused });
    } else if (lower === "f") {
      e.preventDefault?.();
      void toggleFullscreen();
    }
  }

  function bindEvents() {
    el.enabledBtn.addEventListener("click", () => {
      void applyPatch({ enabled: !settings.enabled });
    });

    el.pauseBtn?.addEventListener("click", () => {
      void applyPatch({ paused: !settings.paused });
    });

    el.motionBtn.addEventListener("click", () => {
      void applyPatch({ reducedMotion: !settings.reducedMotion });
    });

    el.fullscreenBtn?.addEventListener("click", () => {
      void toggleFullscreen();
    });
    el.fsExitBtn?.addEventListener("click", () => {
      void toggleFullscreen();
    });

    el.shortcutsToggle?.addEventListener("change", () => {
      void applyPatch({ shortcutsEnabled: Boolean(el.shortcutsToggle?.checked) });
    });

    el.interceptMode.addEventListener("change", () => {
      void applyPatch({ interceptMode: el.interceptMode.value });
    });

    function selectShader(shaderId) {
      void applyPatch({ shader: shaderId });
    }

    el.tabVoice.addEventListener("click", () => selectShader("voice"));
    el.tabSingularity.addEventListener("click", () => selectShader("singularity"));
    el.tabHorizon?.addEventListener("click", () => selectShader("horizon"));
    el.tabCustom?.addEventListener("click", () => selectShader("custom"));

    const tabs = [el.tabVoice, el.tabSingularity, el.tabHorizon, el.tabCustom].filter(Boolean);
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
          selectShader(/** @type {"voice" | "singularity" | "horizon" | "custom"} */ (tabs[targetIdx].dataset.shader));
        }
      });
    });

    el.customPrompt?.addEventListener("input", () => {
      customPromptDraft = String(el.customPrompt?.value ?? "").slice(0, MAX_CUSTOM_PROMPT_LENGTH);
      if (el.customPromptCount) {
        el.customPromptCount.textContent = `${customPromptDraft.length}/${MAX_CUSTOM_PROMPT_LENGTH}`;
      }
    });

    el.customPresets?.addEventListener("click", (e) => {
      const target = /** @type {HTMLElement | null} */ (e.target);
      const chip = target?.closest?.("[data-prompt]") ?? (target?.dataset?.prompt ? target : null);
      const preset = chip?.dataset?.prompt ?? chip?.getAttribute?.("data-prompt");
      if (typeof preset === "string" && preset.trim()) {
        customPromptDraft = preset.trim().slice(0, MAX_CUSTOM_PROMPT_LENGTH);
        if (el.customPrompt) el.customPrompt.value = customPromptDraft;
        if (el.customPromptCount) {
          el.customPromptCount.textContent = `${customPromptDraft.length}/${MAX_CUSTOM_PROMPT_LENGTH}`;
        }
        el.customPrompt?.focus?.();
      }
    });

    el.customSetupLlmBtn?.addEventListener("click", () => {
      void openExtensionOptions("options.html#llm-setup", root);
    });

    el.customGenerateBtn?.addEventListener("click", async () => {
      showError("");
      const promptText = (el.customPrompt?.value ?? customPromptDraft).trim().slice(0, MAX_CUSTOM_PROMPT_LENGTH);
      customPromptDraft = promptText;
      if (!promptText) {
        showError("Please describe your avatar before generating.");
        el.customPrompt?.focus?.();
        return;
      }

      llmConfig = await loadLlmConfig(root);
      if (!isLlmConfigured(llmConfig)) {
        showError("Configure an LLM provider and API key in Setup & Privacy first.");
        if (el.customSetupLlmBtn) el.customSetupLlmBtn.hidden = false;
        return;
      }

      const requestId = `gen-${Date.now()}`;
      genState = {
        status: "generating",
        requestId,
        attempt: 1,
        error: "",
        candidateGlsl: "",
        prompt: promptText,
        updatedAt: Date.now(),
      };
      syncUI();

      let resp = null;
      try {
        resp = await sendRuntimeMessage({
          type: "GENERATE_CUSTOM_SHADER",
          requestId,
          prompt: promptText,
        });
      } catch (err) {
        const msg = err && typeof err === "object" && "message" in err
          ? String(err.message)
          : "Background worker communication failed.";
        genState = { ...genState, status: "error", error: msg };
        showError(msg);
        syncUI();
        return;
      }

      if (cleanedUp) return;

      if (!resp) {
        const msg = "LLM generation requires the extension background service worker.";
        genState = { ...genState, status: "error", error: msg };
        showError(msg);
        syncUI();
        return;
      }

      if (resp.ok && resp.glsl) {
        await compileAndPromoteCandidate(resp.glsl, promptText, requestId, 0);
        return;
      }

      if (resp.code === "ABORTED") {
        genState = { ...DEFAULT_CUSTOM_GEN_STATE };
        syncUI();
        return;
      }

      const errMsg = resp.error || "Failed to generate custom shader.";
      genState = { ...genState, status: "error", error: errMsg };
      showError(errMsg);
      syncUI();
    });

    el.customCancelBtn?.addEventListener("click", async () => {
      await sendRuntimeMessage({ type: "CANCEL_CUSTOM_SHADER" });
      genState = await saveCustomGenState({ ...DEFAULT_CUSTOM_GEN_STATE }, root);
      syncUI();
    });

    el.customRevertBtn?.addEventListener("click", async () => {
      if (!customRecord.previousGlsl || !engine) return;
      const revertTarget = customRecord.previousGlsl;
      const res = typeof engine.setCustomShader === "function"
        ? engine.setCustomShader(revertTarget)
        : { ok: true, error: null };
      if (!res.ok) {
        showError(res.error || "Failed to revert to previous shader.");
        return;
      }
      showError("");
      const now = Date.now();
      customRecord = await saveCustomShaderRecord(
        {
          glsl: revertTarget,
          previousGlsl: customRecord.glsl,
          prompt: customRecord.prompt,
          title: customRecord.title || "Reverted Avatar",
          updatedAt: now,
          status: "ready",
        },
        root
      );
      await applyPatch({ shader: "custom" });
      if (el.customGenStatus) {
        el.customGenStatus.textContent = "Reverted to previous custom shader.";
      }
    });

    el.customApplyGlslBtn?.addEventListener("click", async () => {
      if (!engine || !el.customGlslEditor) return;
      const rawCode = String(el.customGlslEditor.value ?? "");
      const res = typeof engine.setCustomShader === "function"
        ? engine.setCustomShader(rawCode)
        : { ok: true, error: null };
      if (!res.ok) {
        showError(res.error || "Invalid GLSL shader.");
        return;
      }
      showError("");
      const compiledGlsl = typeof engine.getCustomShader === "function"
        ? engine.getCustomShader()
        : rawCode.trim();
      const prevGlsl = customRecord.glsl && customRecord.glsl !== compiledGlsl
        ? customRecord.glsl
        : customRecord.previousGlsl;
      const now = Date.now();
      const title = settings.custom.title || deriveTitleFromPrompt(customPromptDraft);
      customRecord = await saveCustomShaderRecord(
        {
          glsl: compiledGlsl,
          previousGlsl: prevGlsl,
          prompt: customPromptDraft,
          title,
          updatedAt: now,
          status: "ready",
        },
        root
      );
      await applyPatch({
        shader: "custom",
        custom: { prompt: customPromptDraft, title, updatedAt: now },
      });
      if (el.customGenStatus) {
        el.customGenStatus.textContent = "Manual GLSL compiled and applied live!";
      }
    });

    el.customResetGlslBtn?.addEventListener("click", async () => {
      showError("");
      if (engine && typeof engine.setCustomShader === "function") {
        engine.setCustomShader("");
      }
      customRecord = await saveCustomShaderRecord(
        {
          glsl: "",
          previousGlsl: customRecord.glsl || customRecord.previousGlsl,
          prompt: customPromptDraft,
          title: "",
          updatedAt: Date.now(),
          status: "empty",
        },
        root
      );
      if (el.customGlslEditor) {
        el.customGlslEditor.value = DEFAULT_CUSTOM_FRAGMENT_SHADER;
      }
      syncUI();
    });

    el.voicePalette.addEventListener("change", () => {
      void applyPatch({ voice: { palette: Number(el.voicePalette.value) } });
    });
    el.voiceFluid.addEventListener("input", () => {
      void applyPatch({ voice: { fluid: Number(el.voiceFluid.value) } }, { debounceMs: 250 });
    });
    el.voiceFluid.addEventListener("change", () => {
      void applyPatch({ voice: { fluid: Number(el.voiceFluid.value) } });
    });
    el.voiceGlow.addEventListener("input", () => {
      void applyPatch({ voice: { glow: Number(el.voiceGlow.value) } }, { debounceMs: 250 });
    });
    el.voiceGlow.addEventListener("change", () => {
      void applyPatch({ voice: { glow: Number(el.voiceGlow.value) } });
    });

    el.singPalette.addEventListener("change", () => {
      void applyPatch({ singularity: { palette: Number(el.singPalette.value) } });
    });
    el.singSpin.addEventListener("input", () => {
      void applyPatch({ singularity: { spin: Number(el.singSpin.value) } }, { debounceMs: 250 });
    });
    el.singSpin.addEventListener("change", () => {
      void applyPatch({ singularity: { spin: Number(el.singSpin.value) } });
    });
    el.singGravity.addEventListener("input", () => {
      void applyPatch({ singularity: { gravity: Number(el.singGravity.value) } }, { debounceMs: 250 });
    });
    el.singGravity.addEventListener("change", () => {
      void applyPatch({ singularity: { gravity: Number(el.singGravity.value) } });
    });

    el.horizonPalette?.addEventListener("change", () => {
      void applyPatch({ horizon: { palette: Number(el.horizonPalette?.value) } });
    });
    el.horizonSpeed?.addEventListener("input", () => {
      void applyPatch({ horizon: { speed: Number(el.horizonSpeed?.value) } }, { debounceMs: 250 });
    });
    el.horizonSpeed?.addEventListener("change", () => {
      void applyPatch({ horizon: { speed: Number(el.horizonSpeed?.value) } });
    });
    el.horizonPeaks?.addEventListener("input", () => {
      void applyPatch({ horizon: { peaks: Number(el.horizonPeaks?.value) } }, { debounceMs: 250 });
    });
    el.horizonPeaks?.addEventListener("change", () => {
      void applyPatch({ horizon: { peaks: Number(el.horizonPeaks?.value) } });
    });

    for (const shaderId of ["voice", "singularity", "horizon", "custom"]) {
      el.audioToggles[shaderId]?.addEventListener("change", () => {
        void applyPatch({ [shaderId]: { audioReactive: Boolean(el.audioToggles[shaderId]?.checked) } });
      });
      el.cameraToggles[shaderId]?.addEventListener("change", () => {
        void applyPatch({ [shaderId]: { cameraEnabled: Boolean(el.cameraToggles[shaderId]?.checked) } });
      });
    }

    el.audioReactive.addEventListener("change", () => {
      void applyPatch({ audio: { reactive: el.audioReactive.checked } });
    });
    el.audioMode.addEventListener("change", () => {
      void applyPatch({ audio: { mode: el.audioMode.value } });
    });
    el.audioDevice?.addEventListener("change", async () => {
      const deviceId = el.audioDevice?.value ?? "";
      await applyPatch({ audio: { deviceId } });
      if (testAudioPipeline && !testAudioPipeline.isDisposed()) {
        await startTestAudio();
      }
    });
    el.audioGain.addEventListener("input", () => {
      void applyPatch({ audio: { gain: Number(el.audioGain.value) } }, { debounceMs: 250 });
    });
    el.audioGain.addEventListener("change", () => {
      void applyPatch({ audio: { gain: Number(el.audioGain.value) } });
    });
    el.audioReact.addEventListener("input", () => {
      void applyPatch({ audio: { reactivity: Number(el.audioReact.value) } }, { debounceMs: 250 });
    });
    el.audioReact.addEventListener("change", () => {
      void applyPatch({ audio: { reactivity: Number(el.audioReact.value) } });
    });

    el.camEnabled.addEventListener("change", () => {
      void applyPatch({ camera: { enabled: el.camEnabled.checked } });
    });
    el.camDevice?.addEventListener("change", async () => {
      const deviceId = el.camDevice?.value ?? "";
      await applyPatch({ camera: { deviceId } });
      if (cameraCapture.getState().active) {
        const res = await cameraCapture.startCamera(deviceId);
        if (!res.ok) {
          showError(res.error, { offerPermissionSetup: isPermissionError(res.error) });
        }
      }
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
      void applyPatch({ camera: { opacity: Number(el.camOpacity.value) } }, { debounceMs: 250 });
    });
    el.camOpacity.addEventListener("change", () => {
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
      if (testAudioPipeline && !testAudioPipeline.isDisposed()) {
        await stopTestAudio();
        return;
      }
      await startTestAudio();
    });

    el.testTabAudioBtn?.addEventListener("click", () => {
      void toggleTabAudio();
    });

    el.testCamBtn.addEventListener("click", async () => {
      showError("");
      if (cameraCapture.getState().active) {
        await cameraCapture.stop();
        return;
      }
      const res = await cameraCapture.startCamera(settings.camera.deviceId);
      if (!res.ok) {
        showError(res.error, { offerPermissionSetup: isPermissionError(res.error) });
      }
    });

    el.permissionSetupBtn?.addEventListener("click", () => {
      void openExtensionOptions("options.html#permissions", root);
    });

    el.resetViewBtn.addEventListener("click", () => {
      if (engine) engine.resetCamera();
    });

    // Preview canvas pointer/wheel/keyboard interaction
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    const endDrag = (e) => {
      dragging = false;
      engine?.setDragging?.(false);
      if (
        e &&
        typeof e.pointerId === "number" &&
        typeof el.canvas.hasPointerCapture === "function" &&
        el.canvas.hasPointerCapture(e.pointerId) &&
        typeof el.canvas.releasePointerCapture === "function"
      ) {
        try {
          el.canvas.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore already-released capture errors
        }
      }
    };
    el.canvas.addEventListener("pointerdown", (e) => {
      dragging = true;
      engine?.setDragging?.(true);
      lastX = e.clientX;
      lastY = e.clientY;
      if (typeof el.canvas.setPointerCapture === "function" && typeof e.pointerId === "number") {
        try {
          el.canvas.setPointerCapture(e.pointerId);
        } catch {
          // Ignore pointer capture errors
        }
      }
    });
    el.canvas.addEventListener("pointermove", (e) => {
      if (!dragging || !engine) return;
      engine.orbitBy(e.clientX - lastX, e.clientY - lastY);
      lastX = e.clientX;
      lastY = e.clientY;
    });
    el.canvas.addEventListener("pointerup", endDrag);
    el.canvas.addEventListener("pointercancel", endDrag);
    el.canvas.addEventListener("lostpointercapture", () => {
      dragging = false;
      engine?.setDragging?.(false);
    });
    el.canvas.addEventListener("dblclick", () => {
      if (engine) engine.resetCamera();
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
      } else if (e.key.toLowerCase() === "r" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        engine.resetCamera();
      }
    });

    // Portable profile export/import/reset
    el.exportBtn.addEventListener("click", () => {
      const json = serializeAvatarSettings(settings, { customGlsl: customRecord.glsl });
      const blob = new Blob([json], { type: "application/json" });
      const url = createObjectURL(blob);
      const a = doc.createElement("a");
      a.href = url;
      a.download = "shader-avatar-profile.json";
      doc.body.appendChild(a);
      a.click();
      a.remove();
      scheduleTrackedTimeout(() => revokeObjectURL(url), 1000);
      el.statusLine.textContent = "Exported shader-avatar-profile.json";
    });

    el.importBtn.addEventListener("click", () => {
      if (isActionPopup) {
        void openExtensionOptions("options.html#import", root);
        return;
      }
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
        settings = parsed.settings;
        if (parsed.customGlsl) {
          const compiled = engine && typeof engine.setCustomShader === "function"
            ? engine.setCustomShader(parsed.customGlsl)
            : { ok: true, error: null };
          if (!compiled.ok) {
            showError(compiled.error || "Imported custom GLSL failed to compile.");
            return;
          }
          customRecord = await saveCustomShaderRecord(
            {
              glsl: parsed.customGlsl,
              previousGlsl: customRecord.glsl,
              prompt: settings.custom.prompt,
              title: settings.custom.title,
              updatedAt: Date.now(),
              status: "ready",
            },
            root
          );
          customPromptDraft = settings.custom.prompt;
        }
        saveDirty = true;
        await flushPendingSave();
        el.statusLine.textContent = "Imported avatar profile";
      } catch {
        showError("Failed to read profile JSON file.");
      }
    });

    el.resetDefaultsBtn.addEventListener("click", async () => {
      if (isActionPopup && !hasCustomConfirm) {
        if (!resetConfirmArmed) {
          resetConfirmArmed = true;
          el.resetDefaultsBtn.textContent = "Confirm Reset?";
          el.statusLine.textContent = "Click Reset Defaults again within 5 seconds to confirm";
          resetConfirmTimer = scheduleTrackedTimeout(() => {
            resetConfirmTimer = null;
            resetConfirmArmed = false;
            el.resetDefaultsBtn.textContent = "Reset Defaults";
          }, 5000);
          return;
        }
        disarmResetConfirm();
      } else if (!confirmFn("Reset all Shader Avatar settings to defaults?")) {
        return;
      }
      showError("");
      await stopTestAudio();
      await cameraCapture.stop();
      previewCameraActive = false;
      if (engine) {
        engine.resetCamera(true);
      }
      settings = sanitizeAvatarSettings(DEFAULT_AVATAR_SETTINGS);
      saveDirty = true;
      await flushPendingSave();
      el.statusLine.textContent = "Reset avatar settings to defaults";
    });

    el.openOptionsBtn.addEventListener("click", () => {
      void openExtensionOptions("options.html", root);
    });

    doc?.addEventListener?.("fullscreenchange", syncFullscreenUI);
    doc?.addEventListener?.("webkitfullscreenchange", syncFullscreenUI);
    win?.addEventListener?.("keydown", handleWindowKeydown);
    win?.addEventListener?.("pagehide", cleanup);
  }

  function cleanup() {
    if (cleanedUp) return;
    cleanedUp = true;
    void flushPendingSave();
    if (statsIntervalId !== null) {
      clearIntervalFn(statsIntervalId);
      statsIntervalId = null;
    }
    resetConfirmArmed = false;
    resetConfirmTimer = null;
    for (const id of [...trackedTimeouts]) {
      clearTimeoutFn(id);
      trackedTimeouts.delete(id);
    }
    if (unsubStorage) {
      unsubStorage();
      unsubStorage = null;
    }
    if (unsubCustomShader) {
      unsubCustomShader();
      unsubCustomShader = null;
    }
    if (unsubGenState) {
      unsubGenState();
      unsubGenState = null;
    }
    if (detachCamVideoListeners) {
      detachCamVideoListeners();
      detachCamVideoListeners = null;
    }
    doc?.removeEventListener?.("fullscreenchange", syncFullscreenUI);
    doc?.removeEventListener?.("webkitfullscreenchange", syncFullscreenUI);
    win?.removeEventListener?.("keydown", handleWindowKeydown);
    win?.removeEventListener?.("pagehide", cleanup);
    void stopTestAudio();
    void audioCapture.destroy();
    void cameraCapture.destroy();
    if (engine) {
      engine.dispose();
      engine = null;
    }
  }

  async function init() {
    const [loaded, loadedCustom, loadedLlm, loadedGen] = await Promise.all([
      loadStoredAvatarSettingsWithMeta(root),
      loadCustomShaderRecord(root),
      loadLlmConfig(root),
      loadCustomGenState(root),
    ]);
    settings = loaded.settings;
    customRecord = loadedCustom;
    llmConfig = loadedLlm;
    genState = loadedGen;
    customPromptDraft = settings.custom.prompt || customRecord.prompt || "";
    if (!loaded.found && win?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
      settings = mergeAvatarSettings(settings, { reducedMotion: true });
    }
    showError("");
    syncUI();
    bindEvents();

    unsubStorage = subscribeAvatarSettingsChanges((next) => {
      if (saveDirty) return;
      settings = next;
      if (testAudioPipeline && !testAudioPipeline.isDisposed()) {
        testAudioPipeline.setMode(settings.audio.mode);
      }
      syncEngineSettings();
      syncUI();
      void refreshTabStatus();
    }, root);

    unsubCustomShader = subscribeCustomShaderChanges((nextRecord) => {
      customRecord = nextRecord;
      if (engine && typeof engine.setCustomShader === "function") {
        engine.setCustomShader(nextRecord.glsl || "");
      }
      syncUI();
    }, root);

    unsubGenState = subscribeCustomGenStateChanges((nextGen) => {
      genState = nextGen;
      syncUI();
      if (
        nextGen.status === "ready" &&
        nextGen.candidateGlsl &&
        nextGen.requestId !== promotedRequestId
      ) {
        void compileAndPromoteCandidate(
          nextGen.candidateGlsl,
          nextGen.prompt || customPromptDraft,
          nextGen.requestId,
          0
        );
      }
    }, root);

    try {
      engine = engineFactory(el.canvas, {
        initialSettings: getPreviewEngineSettings(),
        initialCustomShader: customRecord.glsl || null,
        doc,
        autoSizeCanvas: false,
        onContextLost(reason) {
          showError(reason || "WebGL2 context lost; fell back to Voice Orb.");
          void applyPatch({ shader: "voice" });
        },
      });
      engine.setSize(el.canvas.width, el.canvas.height);
      engine.start();

      if (
        genState.status === "ready" &&
        genState.candidateGlsl &&
        genState.requestId !== promotedRequestId
      ) {
        await compileAndPromoteCandidate(
          genState.candidateGlsl,
          genState.prompt || customPromptDraft,
          genState.requestId,
          0
        );
      }

      statsIntervalId = setIntervalFn(() => {
        if (!engine) return;
        if (cameraCapture.getState().active) {
          const frame = cameraCapture.getFrame();
          engine.setCameraVideo(frame ? frame.video : null);
        }
        const liveSamples = tabAudioActive
          ? audioCapture.readSamples()
          : (testAudioPipeline && !testAudioPipeline.isDisposed() ? testAudioPipeline.readSamples() : null);
        if (liveSamples) {
          updateAudioLevelMeter(liveSamples);
          drawAudioMeter(liveSamples, isActiveShaderAudioReactive());
        } else {
          drawAudioMeter(null, false);
        }
        const stats = engine.getStats();
        updateBeatDot(stats.beatPulse);
        el.previewFps.textContent = stats.fps > 0 ? `${stats.fps} FPS` : "-- FPS";
      }, 250);
    } catch (err) {
      const msg = err && typeof err === "object" && "message" in err ? String(err.message) : String(err);
      showError(`WebGL2 preview unavailable: ${msg}`);
    }

    await refreshAudioDevices();
    await refreshTabStatus();

    if (!isActionPopup && win?.location?.hash === "#tab-audio" && el.testTabAudioBtn) {
      el.testTabAudioBtn.focus?.();
      el.statusLine.textContent = "Click Device / Tab to capture browser tab or system audio for preview.";
    }
  }

  return {
    init,
    cleanup,
    getSettings: () => sanitizeAvatarSettings(settings),
    applyPatch,
    refreshTabStatus,
    syncUI,
  };
}
