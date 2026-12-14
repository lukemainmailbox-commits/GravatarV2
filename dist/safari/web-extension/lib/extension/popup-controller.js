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
  getWebExtApi,
  loadStoredAvatarSettingsWithMeta,
  openExtensionOptions,
  queryActiveTabStatus,
  saveStoredAvatarSettings,
  subscribeAvatarSettingsChanges,
} from "./webext-api.js";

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
 * @property {typeof createCameraCaptureController} [cameraCaptureFactory]
 * @property {MediaDevices | null} [mediaDevices]
 * @property {(fn: () => void, ms: number) => any} [setTimeoutFn]
 * @property {(id: any) => void} [clearTimeoutFn]
 * @property {(fn: () => void, ms: number) => any} [setIntervalFn]
 * @property {(id: any) => void} [clearIntervalFn]
 * @property {(blob: Blob) => string} [createObjectURL]
 * @property {(url: string) => void} [revokeObjectURL]
 */

/**
 * Populates a `<select>` device picker cleanly while preserving `selectedId`.
 * @param {HTMLSelectElement | null} selectEl
 * @param {MediaDeviceInfo[]} devices
 * @param {string} selectedId
 * @param {string} fallbackPrefix
 */
function populateDeviceSelect(selectEl, devices, selectedId, fallbackPrefix) {
  if (!selectEl || typeof selectEl.ownerDocument?.createElement !== "function" && typeof selectEl.innerHTML !== "string") {
    return;
  }
  const list = Array.isArray(devices) ? devices : [];
  const doc = selectEl.ownerDocument ?? null;
  if (doc && typeof doc.createElement === "function" && typeof selectEl.appendChild === "function") {
    selectEl.innerHTML = "";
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
  const confirmFn = deps.confirmFn ??
    (typeof win?.confirm === "function" ? (msg) => win.confirm(msg) : () => true);

  const api = getWebExtApi(root);
  const isActionPopup = deps.isActionPopup ?? (
    Boolean(api?.runtime?.openOptionsPage) &&
    !String(win?.location?.search ?? "").includes("standalone")
  );

  const el = {
    statusDot: /** @type {HTMLElement} */ (doc.getElementById("status-dot")),
    enabledBtn: /** @type {HTMLButtonElement} */ (doc.getElementById("enabled-btn")),
    errorBox: /** @type {HTMLElement} */ (doc.getElementById("popup-error")),
    errorText: /** @type {HTMLElement | null} */ (doc.getElementById("popup-error-text")),
    permissionSetupBtn: /** @type {HTMLButtonElement | null} */ (doc.getElementById("permission-setup-btn")),
    statusLine: /** @type {HTMLElement} */ (doc.getElementById("popup-status")),
    canvas: /** @type {HTMLCanvasElement} */ (doc.getElementById("preview-canvas")),
    previewFps: /** @type {HTMLElement} */ (doc.getElementById("preview-fps")),
    resetViewBtn: /** @type {HTMLButtonElement} */ (doc.getElementById("reset-view-btn")),
    testMicBtn: /** @type {HTMLButtonElement} */ (doc.getElementById("test-mic-btn")),
    testCamBtn: /** @type {HTMLButtonElement} */ (doc.getElementById("test-cam-btn")),
    motionBtn: /** @type {HTMLButtonElement} */ (doc.getElementById("motion-btn")),
    interceptMode: /** @type {HTMLSelectElement} */ (doc.getElementById("intercept-mode")),
    tabVoice: /** @type {HTMLButtonElement} */ (doc.getElementById("tab-voice")),
    tabSingularity: /** @type {HTMLButtonElement} */ (doc.getElementById("tab-singularity")),
    panelVoice: /** @type {HTMLElement} */ (doc.getElementById("panel-voice")),
    panelSingularity: /** @type {HTMLElement} */ (doc.getElementById("panel-singularity")),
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
    audioReactive: /** @type {HTMLInputElement} */ (doc.getElementById("audio-reactive")),
    audioMode: /** @type {HTMLSelectElement} */ (doc.getElementById("audio-mode")),
    audioDevice: /** @type {HTMLSelectElement | null} */ (doc.getElementById("audio-device")),
    audioGain: /** @type {HTMLInputElement} */ (doc.getElementById("audio-gain")),
    audioGainVal: /** @type {HTMLElement} */ (doc.getElementById("audio-gain-val")),
    audioReact: /** @type {HTMLInputElement} */ (doc.getElementById("audio-react")),
    audioReactVal: /** @type {HTMLElement} */ (doc.getElementById("audio-react-val")),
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
    exportBtn: /** @type {HTMLButtonElement} */ (doc.getElementById("export-btn")),
    importBtn: /** @type {HTMLButtonElement} */ (doc.getElementById("import-btn")),
    importFile: /** @type {HTMLInputElement} */ (doc.getElementById("import-file")),
    resetDefaultsBtn: /** @type {HTMLButtonElement} */ (doc.getElementById("reset-defaults-btn")),
    openOptionsBtn: /** @type {HTMLButtonElement} */ (doc.getElementById("open-options-btn")),
  };

  let settings = sanitizeAvatarSettings(DEFAULT_AVATAR_SETTINGS);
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
  let detachCamVideoListeners = null;
  /** @type {HTMLElement | null} */
  let previewVideoHost = null;
  let cleanedUp = false;

  /**
   * Displays or clears the error banner, optionally exposing the full-tab
   * permission onboarding CTA when a popup `NotAllowedError` occurs.
   *
   * @param {string} msg
   * @param {{ offerPermissionSetup?: boolean }} [opts={}]
   */
  function showError(msg, opts = {}) {
    if (!el.errorBox) return;
    if (!msg) {
      el.errorBox.hidden = true;
      if (el.errorText) el.errorText.textContent = "";
      else el.errorBox.textContent = "";
      if (el.permissionSetupBtn) el.permissionSetupBtn.hidden = true;
      return;
    }
    el.errorBox.hidden = false;
    if (el.errorText) el.errorText.textContent = msg;
    else el.errorBox.textContent = msg;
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
      return settings;
    }
    return {
      ...settings,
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
    if (samples && samples.timeData && samples.timeData.length > 0 && settings.audio.reactive) {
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
    syncRangeReadout(el.voiceFluid, el.voiceFluidVal, (v) => v.toFixed(2));
    syncRangeReadout(el.voiceGlow, el.voiceGlowVal, (v) => v.toFixed(2));

    el.singPalette.value = String(settings.singularity.palette);
    el.singSpin.value = String(settings.singularity.spin);
    el.singGravity.value = String(settings.singularity.gravity);
    syncRangeReadout(el.singSpin, el.singSpinVal, (v) => v.toFixed(2));
    syncRangeReadout(el.singGravity, el.singGravityVal, (v) => v.toFixed(2));

    el.audioReactive.checked = settings.audio.reactive;
    el.audioMode.value = settings.audio.mode;
    if (el.audioDevice) el.audioDevice.value = settings.audio.deviceId;
    el.audioGain.value = String(settings.audio.gain);
    el.audioReact.value = String(settings.audio.reactivity);
    syncRangeReadout(el.audioGain, el.audioGainVal, (v) => `${v.toFixed(1)}x`, (v) => `${v.toFixed(1)} times`);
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

    const shaderLabel = isVoice ? "Voice Orb" : "Singularity";
    el.canvas.setAttribute(
      "aria-label",
      `${shaderLabel} WebGL2 live preview. Drag or use arrow keys to orbit, scroll or plus/minus to zoom, R to reset.`
    );

    syncAudioHints();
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
      const parts = [
        `Live in call (${s.shader === "voice" ? "Voice Orb" : "Singularity"})`,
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
      const json = serializeAvatarSettings(settings);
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
        saveDirty = true;
        await flushPendingSave();
        el.statusLine.textContent = "Imported avatar profile";
      } catch {
        showError("Failed to read profile JSON file.");
      }
    });

    el.resetDefaultsBtn.addEventListener("click", async () => {
      if (!confirmFn("Reset all Shader Avatar settings to defaults?")) {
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
    for (const id of [...trackedTimeouts]) {
      clearTimeoutFn(id);
      trackedTimeouts.delete(id);
    }
    if (unsubStorage) {
      unsubStorage();
      unsubStorage = null;
    }
    if (detachCamVideoListeners) {
      detachCamVideoListeners();
      detachCamVideoListeners = null;
    }
    win?.removeEventListener?.("pagehide", cleanup);
    void stopTestAudio();
    void cameraCapture.destroy();
    if (engine) {
      engine.dispose();
      engine = null;
    }
  }

  async function init() {
    const loaded = await loadStoredAvatarSettingsWithMeta(root);
    settings = loaded.settings;
    if (!loaded.found && win?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
      settings = mergeAvatarSettings(settings, { reducedMotion: true });
    }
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

    try {
      engine = engineFactory(el.canvas, {
        initialSettings: getPreviewEngineSettings(),
        doc,
        autoSizeCanvas: false,
      });
      engine.setSize(el.canvas.width, el.canvas.height);
      engine.start();

      statsIntervalId = setIntervalFn(() => {
        if (!engine) return;
        if (cameraCapture.getState().active) {
          const frame = cameraCapture.getFrame();
          engine.setCameraVideo(frame ? frame.video : null);
        }
        if (testAudioPipeline && !testAudioPipeline.isDisposed()) {
          updateAudioLevelMeter(testAudioPipeline.readSamples());
        }
        const stats = engine.getStats();
        el.previewFps.textContent = stats.fps > 0 ? `${stats.fps} FPS` : "-- FPS";
      }, 250);
    } catch (err) {
      const msg = err && typeof err === "object" && "message" in err ? String(err.message) : String(err);
      showError(`WebGL2 preview unavailable: ${msg}`);
    }

    await refreshAudioDevices();
    await refreshTabStatus();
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
