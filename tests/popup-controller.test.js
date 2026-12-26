import assert from "node:assert/strict";
import {
  AVATAR_STORAGE_KEY,
  CUSTOM_GEN_STATE_KEY,
  CUSTOM_SHADER_STORAGE_KEY,
  LLM_CONFIG_STORAGE_KEY,
} from "../src/extension/webext-api.js";
import { DEFAULT_AVATAR_SETTINGS } from "../src/avatar-settings.js";
import { createPopupController } from "../src/extension/popup-controller.js";

function makeElement(id, tag = "div") {
  const listeners = new Map();
  const classSet = new Set();
  const attrs = new Map();
  const el = {
    id,
    tagName: tag.toUpperCase(),
    value: "",
    checked: false,
    disabled: false,
    hidden: false,
    textContent: "",
    innerHTML: "",
    width: 348,
    height: 196,
    tabIndex: 0,
    files: [],
    style: {},
    dataset: {},
    children: [],
    isConnected: true,
    scrollIntoViewCalls: 0,
    capturedPointers: new Set(),
    classList: {
      add: (c) => classSet.add(c),
      remove: (c) => classSet.delete(c),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classSet.has(c)) classSet.delete(c);
          else classSet.add(c);
        } else if (force) classSet.add(c);
        else classSet.delete(c);
      },
      contains: (c) => classSet.has(c),
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    getAttribute(k) {
      return attrs.get(k) ?? null;
    },
    addEventListener(type, fn) {
      const set = listeners.get(type) ?? new Set();
      set.add(fn);
      listeners.set(type, set);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(type, ev = {}) {
      const eventObj = {
        type,
        target: el,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        ...ev,
      };
      for (const fn of [...(listeners.get(type) ?? [])]) {
        fn(eventObj);
      }
      return eventObj;
    },
    focus() {},
    click() {
      this.clicked = true;
    },
    appendChild(child) {
      this.children.push(child);
    },
    remove() {
      this.isConnected = false;
    },
    scrollIntoView() {
      this.scrollIntoViewCalls++;
    },
    setPointerCapture(id) {
      this.capturedPointers.add(id);
    },
    hasPointerCapture(id) {
      return this.capturedPointers.has(id);
    },
    releasePointerCapture(id) {
      if (!this.capturedPointers.has(id)) {
        const err = new Error("Pointer not captured");
        err.name = "NotFoundError";
        throw err;
      }
      this.capturedPointers.delete(id);
    },
  };
  return el;
}

function createPopupEnv(options = {}) {
  const ids = [
    "status-dot",
    "beat-dot",
    "pause-btn",
    "enabled-btn",
    "popup-error",
    "popup-error-text",
    "permission-setup-btn",
    "popup-status",
    "site-access-bar",
    "site-access-btn",
    "preview-frame",
    "preview-paused-badge",
    "preview-canvas",
    "preview-fps",
    "reset-view-btn",
    "fs-exit-btn",
    "test-mic-btn",
    "test-tab-audio-btn",
    "test-cam-btn",
    "motion-btn",
    "fullscreen-btn",
    "intercept-mode",
    "tab-voice",
    "tab-singularity",
    "tab-horizon",
    "tab-custom",
    "panel-voice",
    "panel-singularity",
    "panel-horizon",
    "panel-custom",
    "custom-prompt",
    "custom-prompt-count",
    "custom-presets",
    "custom-prompt-mode",
    "custom-generate-btn",
    "custom-cancel-btn",
    "custom-revert-btn",
    "custom-gen-status",
    "custom-setup-llm-btn",
    "custom-glsl-editor",
    "custom-apply-glsl-btn",
    "custom-reset-glsl-btn",
    "custom-audio-toggle",
    "custom-camera-toggle",
    "voice-palette",
    "voice-fluid",
    "voice-fluid-val",
    "voice-glow",
    "voice-glow-val",
    "voice-audio-toggle",
    "voice-camera-toggle",
    "singularity-palette",
    "singularity-spin",
    "singularity-spin-val",
    "singularity-gravity",
    "singularity-gravity-val",
    "singularity-audio-toggle",
    "singularity-camera-toggle",
    "horizon-palette",
    "horizon-speed",
    "horizon-speed-val",
    "horizon-peaks",
    "horizon-peaks-val",
    "horizon-audio-toggle",
    "horizon-camera-toggle",
    "audio-reactive",
    "audio-mode",
    "audio-device",
    "audio-gain",
    "audio-gain-val",
    "audio-react",
    "audio-react-val",
    "audio-meter",
    "audio-level-meter",
    "audio-level-fill",
    "audio-hint",
    "cam-enabled",
    "cam-device",
    "cam-blur",
    "cam-mirror",
    "cam-blend",
    "cam-opacity",
    "cam-opacity-val",
    "cam-hint",
    "out-resolution",
    "out-fps",
    "shortcuts-toggle",
    "export-btn",
    "import-btn",
    "import-file",
    "reset-defaults-btn",
    "open-options-btn",
  ];

  const elements = new Map();
  for (const id of ids) {
    const tag = id.includes("btn") || id.startsWith("tab-")
      ? "button"
      : id === "preview-canvas" || id === "audio-meter"
      ? "canvas"
      : id.includes("palette") || id.includes("mode") || id.includes("blend") ||
          id.includes("resolution") || id.includes("fps") || id.includes("device")
      ? "select"
      : "input";
    elements.set(id, makeElement(id, tag));
  }
  elements.get("tab-voice").dataset.shader = "voice";
  elements.get("tab-singularity").dataset.shader = "singularity";
  elements.get("tab-horizon").dataset.shader = "horizon";
  elements.get("tab-custom").dataset.shader = "custom";

  const meterDrawCalls = { clearRect: 0, fillRect: 0 };
  const meterCanvas = elements.get("audio-meter");
  meterCanvas.width = 140;
  meterCanvas.height = 24;
  meterCanvas.getContext = (kind) => (kind === "2d"
    ? {
      fillStyle: "",
      clearRect() {
        meterDrawCalls.clearRect++;
      },
      fillRect() {
        meterDrawCalls.fillRect++;
      },
    }
    : null);

  const previewFrame = elements.get("preview-frame");
  previewFrame.clientWidth = 1280;
  previewFrame.clientHeight = 720;
  const fullscreenState = { requests: 0, exits: 0 };
  const docListeners = new Map();

  const body = makeElement("body", "body");
  const createdAnchors = [];
  const doc = {
    body,
    documentElement: body,
    fullscreenElement: null,
    activeElement: null,
    getElementById(id) {
      return elements.get(id) ?? null;
    },
    createElement(tag) {
      const el = makeElement(`created-${tag}`, tag);
      if (tag === "a") createdAnchors.push(el);
      return el;
    },
    addEventListener(type, fn) {
      const set = docListeners.get(type) ?? new Set();
      set.add(fn);
      docListeners.set(type, set);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(type, ev = {}) {
      for (const fn of [...(docListeners.get(type) ?? [])]) fn({ type, ...ev });
    },
    exitFullscreen: options.omitFullscreenApi ? undefined : async () => {
      fullscreenState.exits++;
      doc.fullscreenElement = null;
      doc.dispatchEvent("fullscreenchange");
    },
  };
  if (!options.omitFullscreenApi) {
    previewFrame.requestFullscreen = async () => {
      if (options.rejectFullscreen) {
        throw new Error("Fullscreen blocked");
      }
      fullscreenState.requests++;
      doc.fullscreenElement = previewFrame;
      doc.dispatchEvent("fullscreenchange");
    };
  }

  const winListeners = new Map();
  const win = {
    location: { search: options.locationSearch ?? "", hash: options.locationHash ?? "" },
    matchMedia() {
      return { matches: Boolean(options.prefersReducedMotion) };
    },
    addEventListener(type, fn) {
      const set = winListeners.get(type) ?? new Set();
      set.add(fn);
      winListeners.set(type, set);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(type, ev = {}) {
      const eventObj = {
        type,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        ...ev,
      };
      for (const fn of [...(winListeners.get(type) ?? [])]) fn(eventObj);
      return eventObj;
    },
  };
  if (options.winConfirm) {
    win.confirm = options.winConfirm;
  }

  const syncMem = new Map();
  const localMem = new Map();
  if (options.initialStored) {
    syncMem.set(AVATAR_STORAGE_KEY, { ...options.initialStored, _updatedAt: 10 });
  }
  if (options.initialLocal) {
    for (const [k, v] of Object.entries(options.initialLocal)) {
      localMem.set(k, v);
    }
  }
  const storageSetCalls = [];
  const storageChangedListeners = new Set();
  const openedUrls = [];
  const reloadedTabIds = [];
  let openedOptionsCount = 0;

  const root = {
    browser: {
      ...(options.permissions ? { permissions: options.permissions } : {}),
      ...(options.scripting ? { scripting: options.scripting } : {}),
      storage: {
        sync: {
          async get(k) {
            return syncMem.has(k) ? { [k]: syncMem.get(k) } : {};
          },
          async set(obj) {
            storageSetCalls.push(structuredClone(obj));
            for (const [k, v] of Object.entries(obj)) syncMem.set(k, v);
          },
        },
        local: {
          async get(k) {
            return localMem.has(k) ? { [k]: localMem.get(k) } : {};
          },
          async set(obj) {
            for (const [k, v] of Object.entries(obj)) localMem.set(k, v);
          },
        },
        onChanged: {
          addListener: (fn) => storageChangedListeners.add(fn),
          removeListener: (fn) => storageChangedListeners.delete(fn),
        },
      },
      runtime: {
        async openOptionsPage() {
          openedOptionsCount++;
        },
        getURL: (p) => `chrome-extension://test/${p}`,
      },
      tabs: {
        async create(opts) {
          openedUrls.push(opts.url);
        },
        async reload(tabId) {
          reloadedTabIds.push(tabId);
        },
        async query() {
          return [{
            id: options.tabId ?? 1,
            url: options.tabUrl ?? "https://meet.google.com/test",
          }];
        },
        async sendMessage() {
          if (options.uninjectedTab) throw new Error("Receiving end does not exist");
          return {
            ok: true,
            status: {
              installed: true,
              enabled: syncMem.get(AVATAR_STORAGE_KEY)?.enabled ?? true,
              paused: syncMem.get(AVATAR_STORAGE_KEY)?.paused ?? false,
              shader: syncMem.get(AVATAR_STORAGE_KEY)?.shader ?? "voice",
              activeVideoSessions: options.activeVideoSessions ?? 0,
              activeAudioPipelines: options.activeAudioPipelines ?? 0,
              videoPassthroughActive: options.videoPassthroughActive ?? false,
              cameraLayerRunning: false,
              audioReactiveRunning: false,
              lastCameraError: options.lastCameraError ?? null,
              ...(options.tabStatus ?? {}),
            },
          };
        },
      },
    },
    open(url) {
      openedUrls.push(url);
    },
  };

  const engineCalls = {
    setSettings: [],
    setCustomShader: [],
    setSize: [],
    orbitBy: [],
    zoomBy: [],
    setDragging: [],
    resetCamera: [],
    setCameraVideo: [],
    setAudioReader: [],
    disposed: false,
  };
  let mockBeatPulse = options.beatPulse ?? 0;

  const engineFactory = (_canvas, opts) => {
    let curSettings = opts.initialSettings;
    let curCustomGlsl = opts.initialCustomShader || "";
    return /** @type {any} */ ({
      setSettings(next) {
        curSettings = next;
        engineCalls.setSettings.push(structuredClone(next));
        return next;
      },
      getSettings: () => curSettings,
      setCustomShader(src) {
        engineCalls.setCustomShader.push(src);
        if (typeof options.customCompileHandler === "function") {
          const res = options.customCompileHandler(src);
          if (res.ok) curCustomGlsl = src;
          return res;
        }
        curCustomGlsl = src;
        return { ok: true, error: null };
      },
      getCustomShader: () => curCustomGlsl,
      setSize(w, h) {
        engineCalls.setSize.push([w, h]);
      },
      start() {},
      stop() {},
      orbitBy(dx, dy) {
        engineCalls.orbitBy.push([dx, dy]);
      },
      zoomBy(f) {
        engineCalls.zoomBy.push(f);
      },
      setDragging(active) {
        engineCalls.setDragging.push(Boolean(active));
      },
      resetCamera(allShaders = false) {
        engineCalls.resetCamera.push(allShaders);
      },
      setCameraVideo(v) {
        engineCalls.setCameraVideo.push(v);
      },
      setAudioReader(fn) {
        engineCalls.setAudioReader.push(fn);
      },
      getStats: () => ({
        running: true,
        fps: 30,
        framesRendered: 1,
        shader: curSettings.shader,
        width: 348,
        height: 196,
        beatPulse: mockBeatPulse,
      }),
      dispose() {
        engineCalls.disposed = true;
      },
    });
  };

  const audioCaptureCalls = { startTab: 0, stop: 0, destroy: 0 };
  const defaultAudioCaptureFactory = (opts = {}) => {
    let tabActive = false;
    return {
      async startMic() {
        return { ok: false, error: "unused" };
      },
      async startTab() {
        audioCaptureCalls.startTab++;
        tabActive = true;
        opts.onStateChange?.({
          mode: "tab",
          active: true,
          deviceId: "",
          label: "Tab Audio",
          status: "Tab: Tab Audio",
          sampleRate: 48000,
          fftSize: 1024,
        });
        return { ok: true, state: { mode: "tab", active: true } };
      },
      async stop() {
        audioCaptureCalls.stop++;
        tabActive = false;
        opts.onStateChange?.({
          mode: "off",
          active: false,
          deviceId: "",
          label: "",
          status: "Audio Off",
          sampleRate: 48000,
          fftSize: 1024,
        });
      },
      async refreshDevices() {
        return [];
      },
      readSamples: () => (tabActive
        ? {
          freqData: new Uint8Array(512).fill(180),
          timeData: new Uint8Array(1024).fill(190),
          sampleRate: 48000,
          fftSize: 1024,
        }
        : null),
      getState: () => ({
        mode: tabActive ? "tab" : "off",
        active: tabActive,
        deviceId: "",
        label: "",
        status: "",
        sampleRate: 48000,
        fftSize: 1024,
      }),
      async destroy() {
        audioCaptureCalls.destroy++;
        tabActive = false;
      },
    };
  };

  // Manual deterministic timer controls to avoid real timer leaks
  let nextTimerId = 1;
  const timers = new Map();
  const intervals = new Map();
  const revokedUrls = [];

  const ctrl = createPopupController({
    doc: /** @type {any} */ (doc),
    win: /** @type {any} */ (win),
    root,
    isActionPopup: options.isActionPopup ?? true,
    confirmFn: options.confirmFn,
    engineFactory: options.engineFactory ?? engineFactory,
    audioPipelineFactory: options.audioPipelineFactory,
    audioCaptureFactory: options.audioCaptureFactory ?? defaultAudioCaptureFactory,
    cameraCaptureFactory: options.cameraCaptureFactory,
    mediaDevices: options.mediaDevices,
    setTimeoutFn(fn, ms) {
      const id = nextTimerId++;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimeoutFn(id) {
      timers.delete(id);
    },
    setIntervalFn(fn, ms) {
      const id = nextTimerId++;
      intervals.set(id, { fn, ms });
      return id;
    },
    clearIntervalFn(id) {
      intervals.delete(id);
    },
    createObjectURL: () => "blob:test-profile",
    revokeObjectURL: (u) => revokedUrls.push(u),
    sendRuntimeMessage: options.sendRuntimeMessage,
  });

  return {
    ctrl,
    elements,
    doc,
    win,
    root,
    syncMem,
    localMem,
    storageSetCalls,
    engineCalls,
    audioCaptureCalls,
    meterDrawCalls,
    fullscreenState,
    openedUrls,
    reloadedTabIds,
    revokedUrls,
    createdAnchors,
    timers,
    intervals,
    docListeners,
    winListeners,
    setBeatPulse(v) {
      mockBeatPulse = v;
    },
    getOpenedOptionsCount: () => openedOptionsCount,
    runIntervals() {
      for (const [, entry] of [...intervals]) {
        entry.fn();
      }
    },
    flushTimers() {
      for (const [id, t] of [...timers]) {
        timers.delete(id);
        t.fn();
      }
    },
    triggerStorageChange(changes) {
      for (const fn of storageChangedListeners) fn(changes);
    },
  };
}

Deno.test("slider input updates local settings, engine, and UI immediately while trailing-debouncing storage writes and flushing on change/pagehide", async () => {
  const env = createPopupEnv();
  await env.ctrl.init();

  const slider = env.elements.get("voice-fluid");
  const valOut = env.elements.get("voice-fluid-val");
  const callsBefore = env.storageSetCalls.length;

  // 80 rapid input events -> 80 optimistic engine updates, 0 immediate storage writes
  for (let i = 1; i <= 80; i++) {
    const val = (0.3 + (i % 15) * 0.1).toFixed(2);
    slider.value = val;
    slider.dispatchEvent("input");
  }
  assert.equal(env.engineCalls.setSettings.length >= 80, true);
  assert.equal(
    env.storageSetCalls.length,
    callsBefore,
    "rapid slider input must debounce storage.sync writes",
  );
  assert.equal(valOut.textContent, Number(slider.value).toFixed(2));

  // Flushing debounce timer writes once
  env.flushTimers();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.storageSetCalls.length, callsBefore + 1);

  // "change" flushes immediately, and "pagehide" flushes any pending slider input
  slider.value = "1.75";
  slider.dispatchEvent("input");
  assert.equal(env.storageSetCalls.length, callsBefore + 1);
  env.win.dispatchEvent("pagehide");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.storageSetCalls.length, callsBefore + 2);
  assert.equal(env.syncMem.get(AVATAR_STORAGE_KEY).voice.fluid, 1.75);
});

Deno.test("Test Camera does not mutate persisted settings.camera.enabled and binds video via loadeddata/playing without waiting for 250ms poll", async () => {
  const camListeners = new Map();
  const fakeVideo = {
    readyState: 0,
    videoWidth: 0,
    videoHeight: 0,
    addEventListener(type, fn) {
      const set = camListeners.get(type) ?? new Set();
      set.add(fn);
      camListeners.set(type, set);
    },
    removeEventListener(type, fn) {
      camListeners.get(type)?.delete(fn);
    },
    emit(type) {
      for (const fn of [...(camListeners.get(type) ?? [])]) fn();
    },
  };

  let camActive = false;
  let camStopCalls = 0;
  let stateCb = null;

  const env = createPopupEnv({
    cameraCaptureFactory(opts) {
      stateCb = opts.onStateChange;
      return {
        async startCamera() {
          camActive = true;
          stateCb?.({
            active: true,
            deviceId: "",
            label: "FaceTime",
            status: "Camera: FaceTime",
            width: 0,
            height: 0,
          });
          return { ok: true, state: { active: true } };
        },
        async stop() {
          camStopCalls++;
          camActive = false;
          stateCb?.({
            active: false,
            deviceId: "",
            label: "",
            status: "Camera Off",
            width: 0,
            height: 0,
          });
        },
        getFrame() {
          return camActive && fakeVideo.readyState >= 2
            ? { video: fakeVideo, width: 1280, height: 720 }
            : null;
        },
        getVideoElement: () => fakeVideo,
        getState: () => ({ active: camActive }),
        async refreshDevices() {
          return [];
        },
        async destroy() {
          await this.stop();
        },
      };
    },
  });

  await env.ctrl.init();
  const writesBefore = env.storageSetCalls.length;
  await env.elements.get("test-cam-btn").dispatchEvent("click");
  await new Promise((r) => setTimeout(r, 0));

  // Persisted settings.camera.enabled must remain false
  assert.equal(
    env.storageSetCalls.length,
    writesBefore,
    "Test Camera must not persist camera.enabled=true",
  );
  assert.equal(env.ctrl.getSettings().camera.enabled, false);
  // Preview engine still has camera enabled locally for preview
  const lastEngineSettings = env.engineCalls.setSettings[env.engineCalls.setSettings.length - 1];
  assert.equal(lastEngineSettings.camera.enabled, true);

  // Frame becomes decoded -> loadeddata binds video immediately without 250ms poll
  fakeVideo.readyState = 2;
  fakeVideo.videoWidth = 1280;
  fakeVideo.videoHeight = 720;
  fakeVideo.emit("loadeddata");
  assert.strictEqual(
    env.engineCalls.setCameraVideo[env.engineCalls.setCameraVideo.length - 1],
    fakeVideo,
  );

  env.win.dispatchEvent("pagehide");
  assert.ok(camStopCalls >= 1);
});

Deno.test("Test Mic routes through createAvatarAudioPipeline, shows hint when audio.reactive is false, and offers options permission action on NotAllowedError", async () => {
  const micTrack = {
    kind: "audio",
    enabled: true,
    readyState: "live",
    stopped: false,
    stop() {
      this.stopped = true;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  let denyMic = false;
  let pipelineMode = "passthrough";
  let pipelineDisposed = false;
  const setModeCalls = [];

  const env = createPopupEnv({
    initialStored: {
      ...DEFAULT_AVATAR_SETTINGS,
      audio: { ...DEFAULT_AVATAR_SETTINGS.audio, reactive: false, mode: "studio" },
    },
    mediaDevices: {
      async enumerateDevices() {
        return [{ deviceId: "mic-1", kind: "audioinput", label: "Built-in Mic" }];
      },
      async getUserMedia() {
        if (denyMic) {
          const err = new Error("Permission denied");
          err.name = "NotAllowedError";
          throw err;
        }
        return { getAudioTracks: () => [micTrack], getTracks: () => [micTrack] };
      },
    },
    audioPipelineFactory(stream, opts) {
      pipelineMode = opts.mode;
      return /** @type {any} */ ({
        setMode(m) {
          pipelineMode = m;
          setModeCalls.push(m);
          return m;
        },
        getMode: () => pipelineMode,
        isMuted: () => pipelineMode === "mute",
        isDisposed: () => pipelineDisposed,
        readSamples: () => ({
          freqData: new Uint8Array(512).fill(150),
          timeData: new Uint8Array(1024).fill(180),
          sampleRate: 48000,
          fftSize: 1024,
        }),
        async dispose() {
          pipelineDisposed = true;
          for (const t of stream.getTracks()) t.stop();
        },
      });
    },
  });

  await env.ctrl.init();
  await env.elements.get("test-mic-btn").dispatchEvent("click");
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(pipelineMode, "studio");
  assert.equal(env.elements.get("audio-hint").hidden, false);
  assert.match(env.elements.get("audio-hint").textContent, /reactive/i);

  // Changing audio-mode updates test pipeline mode
  env.elements.get("audio-mode").value = "mute";
  env.elements.get("audio-mode").dispatchEvent("change");
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(setModeCalls.includes("mute"));

  // Stop test mic, then trigger NotAllowedError -> shows permission setup button
  await env.elements.get("test-mic-btn").dispatchEvent("click");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(pipelineDisposed, true);

  denyMic = true;
  await env.elements.get("test-mic-btn").dispatchEvent("click");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.elements.get("popup-error").hidden, false);
  assert.equal(env.elements.get("permission-setup-btn").hidden, false);

  env.elements.get("permission-setup-btn").dispatchEvent("click");
  assert.ok(env.openedUrls.some((u) => u.includes("options.html#permissions")));

  env.win.dispatchEvent("pagehide");
});

Deno.test("Import JSON delegates to options page in action popup and Export JSON defers URL.revokeObjectURL", async () => {
  const env = createPopupEnv({ isActionPopup: true });
  await env.ctrl.init();

  env.elements.get("import-btn").dispatchEvent("click");
  assert.ok(
    env.openedUrls.some((u) => u.includes("options.html#import")),
    "Action popup Import JSON must open options.html#import instead of closing popup with file picker",
  );

  env.elements.get("export-btn").dispatchEvent("click");
  assert.equal(env.revokedUrls.length, 0, "Export JSON must not revoke Blob URL synchronously");
  env.flushTimers();
  assert.deepEqual(env.revokedUrls, ["blob:test-profile"]);

  env.win.dispatchEvent("pagehide");
});

Deno.test("canvas handles pointercancel, lostpointercapture, guarded releasePointerCapture, and ignores Cmd+R / Ctrl+R on R key", async () => {
  const env = createPopupEnv();
  await env.ctrl.init();
  const canvas = env.elements.get("preview-canvas");

  // Pointerup without capture must not throw NotFoundError
  canvas.dispatchEvent("pointerup", { pointerId: 99 });

  // pointerdown -> pointercancel resets dragging
  canvas.dispatchEvent("pointerdown", { pointerId: 1, clientX: 10, clientY: 10 });
  canvas.dispatchEvent("pointercancel", { pointerId: 1 });
  const orbitsBefore = env.engineCalls.orbitBy.length;
  canvas.dispatchEvent("pointermove", { pointerId: 1, clientX: 50, clientY: 50 });
  assert.equal(env.engineCalls.orbitBy.length, orbitsBefore);

  // pointerdown -> lostpointercapture resets dragging
  canvas.dispatchEvent("pointerdown", { pointerId: 2, clientX: 10, clientY: 10 });
  canvas.dispatchEvent("lostpointercapture", { pointerId: 2 });
  canvas.dispatchEvent("pointermove", { pointerId: 2, clientX: 80, clientY: 80 });
  assert.equal(env.engineCalls.orbitBy.length, orbitsBefore);

  // Cmd+R / Ctrl+R must NOT be intercepted by R shortcut
  const cmdR = canvas.dispatchEvent("keydown", { key: "r", metaKey: true });
  assert.equal(cmdR.defaultPrevented, false);
  assert.equal(env.engineCalls.resetCamera.length, 0);

  const ctrlR = canvas.dispatchEvent("keydown", { key: "r", ctrlKey: true });
  assert.equal(ctrlR.defaultPrevented, false);

  // Plain R resets camera
  const plainR = canvas.dispatchEvent("keydown", { key: "r" });
  assert.equal(plainR.defaultPrevented, true);
  assert.equal(env.engineCalls.resetCamera.length, 1);

  env.win.dispatchEvent("pagehide");
});

Deno.test("init respects persisted reducedMotion: false, Reset Defaults resets all shaders & stops cameraCapture, and pagehide cleans up timers", async () => {
  let camStopped = false;
  const env = createPopupEnv({
    prefersReducedMotion: true,
    confirmFn: () => true,
    initialStored: { ...DEFAULT_AVATAR_SETTINGS, reducedMotion: false },
    cameraCaptureFactory: () => ({
      startCamera: async () => ({ ok: true, state: { active: true } }),
      stop: async () => {
        camStopped = true;
      },
      getFrame: () => null,
      getState: () => ({ active: false }),
      refreshDevices: async () => [],
      destroy: async () => {
        camStopped = true;
      },
    }),
  });

  await env.ctrl.init();
  assert.equal(
    env.ctrl.getSettings().reducedMotion,
    false,
    "OS prefers-reduced-motion must not override explicitly saved reducedMotion: false",
  );

  await env.elements.get("reset-defaults-btn").dispatchEvent("click");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(camStopped, true);
  assert.ok(
    env.engineCalls.resetCamera.includes(true),
    "Reset Defaults should reset all shaders' cameras",
  );

  assert.ok(env.intervals.size > 0);
  env.win.dispatchEvent("pagehide");
  assert.equal(env.intervals.size, 0, "pagehide must clear stats polling interval");
  assert.equal(env.engineCalls.disposed, true);
});

Deno.test("syncUI formats step=0.05 sliders to .toFixed(2), subscribes to storage.onChanged, and disables dependent controls", async () => {
  const env = createPopupEnv({
    initialStored: {
      ...DEFAULT_AVATAR_SETTINGS,
      voice: { fluid: 1.05, glow: 0.95, palette: 0 },
      camera: { ...DEFAULT_AVATAR_SETTINGS.camera, enabled: false },
      audio: { ...DEFAULT_AVATAR_SETTINGS.audio, reactive: false },
    },
  });

  await env.ctrl.init();
  assert.equal(env.elements.get("voice-fluid-val").textContent, "1.05");
  assert.equal(env.elements.get("voice-fluid").getAttribute("aria-valuetext"), "1.05");
  assert.equal(env.elements.get("voice-glow-val").textContent, "0.95");
  assert.equal(env.elements.get("cam-blur").disabled, true);
  assert.equal(env.elements.get("cam-opacity").disabled, true);
  assert.equal(env.elements.get("audio-gain").disabled, true);
  assert.equal(env.elements.get("audio-react").disabled, true);

  // External storage.onChanged update syncs UI live
  env.triggerStorageChange({
    [AVATAR_STORAGE_KEY]: {
      newValue: {
        ...DEFAULT_AVATAR_SETTINGS,
        shader: "singularity",
        camera: { ...DEFAULT_AVATAR_SETTINGS.camera, enabled: true },
        audio: { ...DEFAULT_AVATAR_SETTINGS.audio, reactive: true },
        _updatedAt: 500,
      },
    },
  });
  assert.equal(env.ctrl.getSettings().shader, "singularity");
  assert.equal(env.elements.get("cam-blur").disabled, false);
  assert.equal(env.elements.get("audio-gain").disabled, false);

  env.win.dispatchEvent("pagehide");
});

Deno.test("4-tab keyboard navigation cycles voice -> singularity -> horizon -> custom -> voice", async () => {
  const env = createPopupEnv();
  await env.ctrl.init();

  const tabVoice = env.elements.get("tab-voice");
  const tabSing = env.elements.get("tab-singularity");
  const tabHorizon = env.elements.get("tab-horizon");
  const tabCustom = env.elements.get("tab-custom");
  tabVoice.dispatchEvent("keydown", { key: "ArrowRight" });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.ctrl.getSettings().shader, "singularity");

  tabSing.dispatchEvent("keydown", { key: "ArrowDown" });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.ctrl.getSettings().shader, "horizon");
  assert.equal(tabHorizon.getAttribute("aria-selected"), "true");

  tabHorizon.dispatchEvent("keydown", { key: "ArrowRight" });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.ctrl.getSettings().shader, "custom");
  assert.equal(tabCustom.getAttribute("aria-selected"), "true");

  tabCustom.dispatchEvent("keydown", { key: "ArrowUp" });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.ctrl.getSettings().shader, "horizon");

  tabHorizon.dispatchEvent("keydown", { key: "Home" });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.ctrl.getSettings().shader, "voice");

  tabVoice.dispatchEvent("keydown", { key: "End" });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.ctrl.getSettings().shader, "custom");

  env.win.dispatchEvent("pagehide");
});

Deno.test("Custom tab generates GLSL, runs up-to-2x compile repair loop, promotes to storage.local, and supports revert and manual edit", async () => {
  const brokenGlsl =
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=brokenSym;}";
  const repairedGlsl =
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(0.1,0.9,0.7,1.0);}";
  const starterWorking =
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(0.2,0.4,0.8,1.0);}";
  const sentMessages = [];

  const env = createPopupEnv({
    initialLocal: {
      [LLM_CONFIG_STORAGE_KEY]: {
        provider: "openai",
        endpointUrl: "https://api.openai.com/v1",
        model: "gpt-6-luna",
        apiKey: "sk-test",
      },
      [CUSTOM_SHADER_STORAGE_KEY]: {
        glsl: starterWorking,
        previousGlsl: "",
        prompt: "Initial",
        title: "Initial",
        updatedAt: 1,
        status: "ready",
      },
    },
    customCompileHandler(src) {
      if (src.includes("brokenSym")) {
        return { ok: false, error: "ERROR: 0:4: 'brokenSym' : undeclared identifier" };
      }
      return { ok: true, error: null };
    },
    async sendRuntimeMessage(msg) {
      sentMessages.push(msg);
      if (msg.type === "GENERATE_CUSTOM_SHADER") {
        return { ok: true, glsl: brokenGlsl, requestId: msg.requestId };
      }
      if (msg.type === "REPAIR_CUSTOM_SHADER") {
        return { ok: true, glsl: repairedGlsl, requestId: msg.requestId };
      }
      return { ok: true };
    },
  });

  await env.ctrl.init();
  env.elements.get("custom-prompt").value = "Glowing emerald aurora ring";
  env.elements.get("custom-prompt").dispatchEvent("input");
  await env.elements.get("custom-generate-btn").dispatchEvent("click");
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(sentMessages[0].type, "GENERATE_CUSTOM_SHADER");
  assert.equal(sentMessages[1].type, "REPAIR_CUSTOM_SHADER");
  assert.match(sentMessages[1].compilerError, /brokenSym/);
  assert.equal(env.localMem.get(CUSTOM_SHADER_STORAGE_KEY).glsl, repairedGlsl);
  assert.equal(env.localMem.get(CUSTOM_SHADER_STORAGE_KEY).previousGlsl, starterWorking);
  assert.equal(env.ctrl.getSettings().shader, "custom");
  assert.equal(env.elements.get("custom-revert-btn").hidden, false);

  // Revert restores starterWorking
  await env.elements.get("custom-revert-btn").dispatchEvent("click");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.localMem.get(CUSTOM_SHADER_STORAGE_KEY).glsl, starterWorking);

  // Manual GLSL failure surfaces error without overwriting storage
  env.elements.get("custom-glsl-editor").value = brokenGlsl;
  await env.elements.get("custom-apply-glsl-btn").dispatchEvent("click");
  assert.equal(env.elements.get("popup-error").hidden, false);
  assert.equal(env.localMem.get(CUSTOM_SHADER_STORAGE_KEY).glsl, starterWorking);

  env.win.dispatchEvent("pagehide");
});

Deno.test("Popup init promotes completed background custom generation state after popup reopen", async () => {
  const readyGlsl =
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(0.9,0.5,0.2,1.0);}";
  const env = createPopupEnv({
    initialLocal: {
      [LLM_CONFIG_STORAGE_KEY]: { provider: "gemini", apiKey: "gem-test" },
      [CUSTOM_GEN_STATE_KEY]: {
        status: "ready",
        requestId: "gen-bg-1",
        attempt: 1,
        error: "",
        candidateGlsl: readyGlsl,
        prompt: "Solar phoenix",
        updatedAt: 50,
      },
    },
  });

  await env.ctrl.init();
  assert.equal(env.localMem.get(CUSTOM_SHADER_STORAGE_KEY).glsl, readyGlsl);
  assert.equal(env.ctrl.getSettings().shader, "custom");
  assert.equal(env.localMem.get(CUSTOM_GEN_STATE_KEY).status, "idle");

  env.win.dispatchEvent("pagehide");
});

Deno.test("Popup shows free Google Gemini BYOK / Ollama guidance when LLM is unconfigured", async () => {
  const env = createPopupEnv({
    initialLocal: {
      [LLM_CONFIG_STORAGE_KEY]: { provider: "gemini", endpointUrl: "", model: "", apiKey: "" },
    },
  });
  await env.ctrl.init();
  assert.match(env.elements.get("custom-gen-status").textContent, /Google Gemini/i);
  assert.match(env.elements.get("custom-gen-status").textContent, /Ollama/i);
  assert.equal(env.elements.get("custom-setup-llm-btn").hidden, false);
  env.win.dispatchEvent("pagehide");
});

Deno.test("popup displays passthrough status when disabled in call and prioritizes lastCameraError notice", async () => {
  // 1. Passthrough status when Avatar Off during active call
  {
    const env = createPopupEnv({
      initialStored: { ...DEFAULT_AVATAR_SETTINGS, enabled: false },
      activeVideoSessions: 1,
      activeAudioPipelines: 1,
      videoPassthroughActive: true,
    });

    await env.ctrl.init();
    assert.equal(
      env.elements.get("popup-status").textContent,
      "Avatar off — passing through real camera/mic",
    );

    env.win.dispatchEvent("pagehide");
  }

  // 2. Permission error notice takes priority over passthrough status
  {
    const env = createPopupEnv({
      initialStored: { ...DEFAULT_AVATAR_SETTINGS, enabled: false },
      activeVideoSessions: 1,
      lastCameraError:
        "Allow camera access on this tab to switch to real webcam (permission required)",
    });

    await env.ctrl.init();
    assert.equal(
      env.elements.get("popup-status").textContent,
      "Camera notice: Allow camera access on this tab to switch to real webcam (permission required)",
    );

    env.win.dispatchEvent("pagehide");
  }
});

Deno.test("toggling #enabled-btn sets .is-paused and PAUSED badge while keeping preview AvatarEngine enabled", async () => {
  const env = createPopupEnv({
    initialStored: { ...DEFAULT_AVATAR_SETTINGS, enabled: true },
  });

  await env.ctrl.init();
  const frame = env.elements.get("preview-frame");
  const badge = env.elements.get("preview-paused-badge");
  const btn = env.elements.get("enabled-btn");

  assert.equal(frame.classList.contains("is-paused"), false);
  assert.equal(badge.hidden, true);
  assert.equal(btn.textContent, "Avatar On");
  assert.equal(btn.getAttribute("aria-pressed"), "true");

  btn.dispatchEvent("click");
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(env.ctrl.getSettings().enabled, false);
  assert.equal(frame.classList.contains("is-paused"), true);
  assert.equal(badge.hidden, false);
  assert.equal(badge.textContent, "OFF");
  assert.equal(btn.textContent, "Avatar Off");
  assert.equal(btn.getAttribute("aria-pressed"), "false");
  assert.equal(
    env.engineCalls.setSettings[env.engineCalls.setSettings.length - 1].enabled,
    true,
    "Popup preview AvatarEngine must stay enabled: true so preview canvas does not go blank",
  );

  btn.dispatchEvent("click");
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(env.ctrl.getSettings().enabled, true);
  assert.equal(frame.classList.contains("is-paused"), false);
  assert.equal(badge.hidden, true);
  assert.equal(btn.textContent, "Avatar On");
  assert.equal(btn.getAttribute("aria-pressed"), "true");

  env.win.dispatchEvent("pagehide");
});

Deno.test("action popup Reset Defaults uses inline two-step confirmation without calling window.confirm()", async () => {
  let camStopped = false;
  let winConfirmCalled = false;
  const env = createPopupEnv({
    isActionPopup: true,
    winConfirm() {
      winConfirmCalled = true;
      throw new Error("window.confirm must not be called in action popup");
    },
    initialStored: { ...DEFAULT_AVATAR_SETTINGS, shader: "singularity" },
    cameraCaptureFactory: () => ({
      startCamera: async () => ({ ok: true, state: { active: true } }),
      stop: async () => {
        camStopped = true;
      },
      getFrame: () => null,
      getState: () => ({ active: false }),
      refreshDevices: async () => [],
      destroy: async () => {},
    }),
  });

  await env.ctrl.init();
  const resetBtn = env.elements.get("reset-defaults-btn");
  const statusEl = env.elements.get("popup-status");
  const writesBefore = env.storageSetCalls.length;

  // First click arms inline confirmation without resetting
  await resetBtn.dispatchEvent("click");
  assert.equal(winConfirmCalled, false);
  assert.equal(resetBtn.textContent, "Confirm Reset?");
  assert.equal(statusEl.textContent, "Click Reset Defaults again within 5 seconds to confirm");
  assert.equal(env.ctrl.getSettings().shader, "singularity");
  assert.equal(camStopped, false);
  assert.equal(env.storageSetCalls.length, writesBefore);

  // Second click performs full reset and restores button label
  await resetBtn.dispatchEvent("click");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(winConfirmCalled, false);
  assert.equal(camStopped, true);
  assert.equal(env.ctrl.getSettings().shader, DEFAULT_AVATAR_SETTINGS.shader);
  assert.ok(env.engineCalls.resetCamera.includes(true));
  assert.equal(resetBtn.textContent, "Reset Defaults");
  assert.equal(statusEl.textContent, "Reset avatar settings to defaults");

  env.win.dispatchEvent("pagehide");
});

Deno.test("inline Reset Defaults confirmation reverts after 5s timeout, clears timer on pagehide, and respects injected confirmFn returning false", async () => {
  // 1. Timeout expiry disarms button; pagehide clears pending timer
  {
    const env = createPopupEnv({
      isActionPopup: true,
      initialStored: { ...DEFAULT_AVATAR_SETTINGS, shader: "singularity" },
    });
    await env.ctrl.init();
    const resetBtn = env.elements.get("reset-defaults-btn");

    await resetBtn.dispatchEvent("click");
    assert.equal(resetBtn.textContent, "Confirm Reset?");
    assert.equal(env.timers.size, 1);

    env.flushTimers();
    assert.equal(resetBtn.textContent, "Reset Defaults");
    assert.equal(env.ctrl.getSettings().shader, "singularity");

    // Re-arm and verify pagehide cleans up timer without resetting
    await resetBtn.dispatchEvent("click");
    assert.equal(resetBtn.textContent, "Confirm Reset?");
    assert.equal(env.timers.size, 1);
    env.win.dispatchEvent("pagehide");
    assert.equal(env.timers.size, 0);
  }

  // 2. Injected confirmFn returning false cancels reset cleanly
  {
    let confirmCalls = 0;
    const env = createPopupEnv({
      isActionPopup: true,
      confirmFn() {
        confirmCalls++;
        return false;
      },
      initialStored: { ...DEFAULT_AVATAR_SETTINGS, shader: "singularity" },
    });
    await env.ctrl.init();
    await env.elements.get("reset-defaults-btn").dispatchEvent("click");
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(confirmCalls, 1);
    assert.equal(env.ctrl.getSettings().shader, "singularity");
    env.win.dispatchEvent("pagehide");
  }
});

Deno.test("populateDeviceSelect populates devices via replaceChildren() or textContent without assigning innerHTML", async () => {
  const mediaDevices = {
    async enumerateDevices() {
      return [
        { kind: "audioinput", deviceId: "mic-1", label: "Studio Mic" },
        { kind: "audioinput", deviceId: "shader-avatar-mic", label: "Shader Avatar Mic" },
        { kind: "videoinput", deviceId: "cam-1", label: "FaceTime HD" },
        { kind: "videoinput", deviceId: "shader-avatar-cam", label: "Shader Avatar Camera" },
      ];
    },
  };

  const env = createPopupEnv({
    mediaDevices,
    initialStored: {
      ...DEFAULT_AVATAR_SETTINGS,
      audio: { ...DEFAULT_AVATAR_SETTINGS.audio, deviceId: "mic-1" },
      camera: { ...DEFAULT_AVATAR_SETTINGS.camera, deviceId: "cam-1" },
    },
  });

  const audioSelect = env.elements.get("audio-device");
  const camSelect = env.elements.get("cam-device");
  audioSelect.ownerDocument = env.doc;
  camSelect.ownerDocument = env.doc;

  let replaceChildrenCalls = 0;
  audioSelect.replaceChildren = () => {
    replaceChildrenCalls++;
    audioSelect.children = [];
  };

  // Throw if innerHTML is ever assigned on either select
  for (const sel of [audioSelect, camSelect]) {
    Object.defineProperty(sel, "innerHTML", {
      configurable: true,
      get() {
        return "";
      },
      set() {
        throw new Error("innerHTML must not be assigned on device select elements");
      },
    });
  }

  // Simulate minimal mock without replaceChildren() on camSelect by clearing children on textContent = ""
  Object.defineProperty(camSelect, "textContent", {
    configurable: true,
    get() {
      return "";
    },
    set(val) {
      if (val === "") camSelect.children = [];
    },
  });

  await env.ctrl.init();
  assert.equal(replaceChildrenCalls, 1);
  assert.deepEqual(
    audioSelect.children.map((o) => [o.value, o.textContent]),
    [
      ["", "System Default"],
      ["mic-1", "Studio Mic"],
    ],
  );
  assert.equal(audioSelect.value, "mic-1");

  assert.deepEqual(
    camSelect.children.map((o) => [o.value, o.textContent]),
    [
      ["", "System Default"],
      ["cam-1", "FaceTime HD"],
    ],
  );
  assert.equal(camSelect.value, "cam-1");

  env.win.dispatchEvent("pagehide");
});

Deno.test("Horizon palette saves immediately, speed/peaks debounce input and flush on change, and per-shader Sound/Camera toggles stay independent", async () => {
  const env = createPopupEnv({
    initialStored: { ...DEFAULT_AVATAR_SETTINGS, shader: "horizon" },
    activeVideoSessions: 1,
    tabStatus: { installed: true, enabled: true, shader: "horizon", activeVideoSessions: 1 },
  });
  await env.ctrl.init();
  assert.match(env.elements.get("popup-status").textContent, /Sonic Horizon/);

  const callsBefore = env.storageSetCalls.length;
  const pal = env.elements.get("horizon-palette");
  pal.value = "4";
  pal.dispatchEvent("change");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.ctrl.getSettings().horizon.palette, 4);
  assert.equal(env.storageSetCalls.length, callsBefore + 1);

  const speed = env.elements.get("horizon-speed");
  speed.value = "1.85";
  speed.dispatchEvent("input");
  assert.equal(env.elements.get("horizon-speed-val").textContent, "1.85");
  assert.equal(
    env.storageSetCalls.length,
    callsBefore + 1,
    "speed input should debounce storage writes",
  );
  env.flushTimers();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.ctrl.getSettings().horizon.speed, 1.85);
  assert.equal(env.storageSetCalls.length, callsBefore + 2);

  const peaks = env.elements.get("horizon-peaks");
  peaks.value = "1.45";
  peaks.dispatchEvent("change");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.ctrl.getSettings().horizon.peaks, 1.45);
  assert.equal(env.elements.get("horizon-peaks-val").textContent, "1.45");

  for (const shader of ["voice", "singularity", "horizon", "custom"]) {
    const aToggle = env.elements.get(`${shader}-audio-toggle`);
    const cToggle = env.elements.get(`${shader}-camera-toggle`);
    aToggle.checked = false;
    aToggle.dispatchEvent("change");
    cToggle.checked = false;
    cToggle.dispatchEvent("change");
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(env.ctrl.getSettings()[shader].audioReactive, false);
    assert.equal(env.ctrl.getSettings()[shader].cameraEnabled, false);
  }
  assert.equal(
    env.ctrl.getSettings().audio.reactive,
    true,
    "per-shader Sound toggle must not mutate global audio.reactive",
  );
  assert.equal(
    env.ctrl.getSettings().camera.enabled,
    false,
    "per-shader Camera toggle must not mutate global camera.enabled",
  );

  env.win.dispatchEvent("pagehide");
});

Deno.test("Pause button toggles settings.paused independently from #enabled-btn, and beat dot + 24-bar audio meter update during live audio", async () => {
  const env = createPopupEnv({
    isActionPopup: false,
    beatPulse: 0.72,
    initialStored: {
      ...DEFAULT_AVATAR_SETTINGS,
      enabled: true,
      paused: false,
      reducedMotion: false,
    },
  });
  await env.ctrl.init();

  const pauseBtn = env.elements.get("pause-btn");
  const beatDot = env.elements.get("beat-dot");
  pauseBtn.dispatchEvent("click");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.ctrl.getSettings().paused, true);
  assert.equal(env.ctrl.getSettings().enabled, true);
  assert.equal(pauseBtn.getAttribute("aria-pressed"), "true");
  assert.equal(pauseBtn.textContent, "Resume");
  assert.equal(env.elements.get("preview-paused-badge").hidden, false);
  assert.equal(env.elements.get("preview-paused-badge").textContent, "FROZEN");

  // Beat dot hidden when no live audio
  env.runIntervals();
  assert.equal(beatDot.classList.contains("visible"), false);

  // Start tab audio while paused -> beat dot stays suppressed
  await env.elements.get("test-tab-audio-btn").dispatchEvent("click");
  await new Promise((r) => setTimeout(r, 0));
  env.runIntervals();
  assert.equal(beatDot.classList.contains("visible"), false);

  // Unpause during live tab audio -> draws 24-bar meter & shows beat dot
  pauseBtn.dispatchEvent("click");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.ctrl.getSettings().paused, false);
  env.runIntervals();
  assert.equal(beatDot.classList.contains("visible"), true);
  assert.ok(env.meterDrawCalls.clearRect >= 1);
  assert.ok(env.meterDrawCalls.fillRect >= 24);

  // Reduce Motion hides beat dot even during live audio
  env.elements.get("motion-btn").dispatchEvent("click");
  await new Promise((r) => setTimeout(r, 0));
  env.runIntervals();
  assert.equal(beatDot.classList.contains("visible"), false);

  // Re-enable motion, disable per-shader audioReactive -> beat dot hidden
  env.elements.get("motion-btn").dispatchEvent("click");
  env.elements.get("voice-audio-toggle").checked = false;
  env.elements.get("voice-audio-toggle").dispatchEvent("change");
  await new Promise((r) => setTimeout(r, 0));
  env.runIntervals();
  assert.equal(beatDot.classList.contains("visible"), false);

  env.win.dispatchEvent("pagehide");
  assert.equal(env.audioCaptureCalls.destroy, 1);
});

Deno.test("Device/Tab audio and Fullscreen route to standalone popup in action popup and run directly in standalone mode with error handling", async () => {
  // 1. Action popup routes to popup.html?standalone=1
  {
    const env = createPopupEnv({ isActionPopup: true });
    await env.ctrl.init();

    await env.elements.get("test-tab-audio-btn").dispatchEvent("click");
    env.elements.get("fullscreen-btn").dispatchEvent("click");
    assert.ok(env.openedUrls.some((u) => u.includes("popup.html?standalone=1#tab-audio")));
    assert.ok(env.openedUrls.some((u) => u.endsWith("popup.html?standalone=1")));
    assert.equal(env.audioCaptureCalls.startTab, 0);
    assert.equal(env.fullscreenState.requests, 0);

    env.win.dispatchEvent("pagehide");
  }

  // 2. Standalone mode runs startTab() and Fullscreen API, plus cleanup removes listeners
  {
    const env = createPopupEnv({ isActionPopup: false, locationSearch: "?standalone=1" });
    await env.ctrl.init();

    await env.elements.get("test-tab-audio-btn").dispatchEvent("click");
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(env.audioCaptureCalls.startTab, 1);
    assert.equal(env.elements.get("test-tab-audio-btn").getAttribute("aria-pressed"), "true");

    await env.elements.get("fullscreen-btn").dispatchEvent("click");
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(env.fullscreenState.requests, 1);
    assert.equal(env.elements.get("fullscreen-btn").getAttribute("aria-pressed"), "true");
    assert.equal(env.elements.get("fs-exit-btn").hidden, false);

    await env.elements.get("fs-exit-btn").dispatchEvent("click");
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(env.fullscreenState.exits, 1);
    assert.equal(env.elements.get("fullscreen-btn").getAttribute("aria-pressed"), "false");

    env.win.dispatchEvent("pagehide");
    assert.equal(env.docListeners.get("fullscreenchange")?.size ?? 0, 0);
    assert.equal(env.winListeners.get("keydown")?.size ?? 0, 0);
  }

  // 3. Sad path: cancelled startTab & rejected/missing Fullscreen API
  {
    const env = createPopupEnv({
      isActionPopup: false,
      rejectFullscreen: true,
      audioCaptureFactory: (opts) => ({
        async startMic() {
          return { ok: false, error: "unused" };
        },
        async startTab() {
          opts?.onStateChange?.({
            mode: "off",
            active: false,
            deviceId: "",
            label: "",
            status: "Cancelled",
            sampleRate: 48000,
            fftSize: 1024,
          });
          return { ok: false, error: "Tab/system audio share was cancelled or blocked." };
        },
        async stop() {},
        async refreshDevices() {
          return [];
        },
        readSamples: () => null,
        getState: () => ({
          mode: "off",
          active: false,
          deviceId: "",
          label: "",
          status: "",
          sampleRate: 48000,
          fftSize: 1024,
        }),
        async destroy() {},
      }),
    });
    await env.ctrl.init();

    await env.elements.get("test-tab-audio-btn").dispatchEvent("click");
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(env.elements.get("test-tab-audio-btn").getAttribute("aria-pressed"), "false");
    assert.equal(env.elements.get("popup-error").hidden, false);
    assert.match(env.elements.get("popup-error-text").textContent, /cancelled/i);

    await env.elements.get("fullscreen-btn").dispatchEvent("click");
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(env.elements.get("fullscreen-btn").getAttribute("aria-pressed"), "false");

    env.win.dispatchEvent("pagehide");
  }
});

Deno.test("canvas dblclick resets camera, pointer drag calls setDragging(true/false), and single-key shortcuts respect opt-out, modifiers, and form targets", async () => {
  const env = createPopupEnv({ isActionPopup: false });
  await env.ctrl.init();

  const canvas = env.elements.get("preview-canvas");
  canvas.dispatchEvent("dblclick");
  assert.equal(env.engineCalls.resetCamera.length, 1);

  canvas.dispatchEvent("pointerdown", { pointerId: 1, clientX: 10, clientY: 10 });
  assert.equal(env.engineCalls.setDragging[env.engineCalls.setDragging.length - 1], true);
  canvas.dispatchEvent("pointerup", { pointerId: 1 });
  assert.equal(env.engineCalls.setDragging[env.engineCalls.setDragging.length - 1], false);

  // Keys 1-4 select shaders
  env.win.dispatchEvent("keydown", { key: "3", target: { tagName: "BODY" } });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.ctrl.getSettings().shader, "horizon");

  env.win.dispatchEvent("keydown", { key: "4", target: { tagName: "BODY" } });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.ctrl.getSettings().shader, "custom");

  // Key P toggles pause
  env.win.dispatchEvent("keydown", { key: "p", target: { tagName: "BODY" } });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.ctrl.getSettings().paused, true);

  // Key F toggles fullscreen in standalone mode
  env.win.dispatchEvent("keydown", { key: "f", target: { tagName: "BODY" } });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.fullscreenState.requests, 1);

  // Ignored in INPUT / SELECT / TEXTAREA and when modifier held
  for (const tagName of ["INPUT", "SELECT", "TEXTAREA"]) {
    env.win.dispatchEvent("keydown", { key: "2", target: { tagName } });
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(env.ctrl.getSettings().shader, "custom");
  }
  env.win.dispatchEvent("keydown", { key: "2", metaKey: true, target: { tagName: "BODY" } });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.ctrl.getSettings().shader, "custom");

  // Disabling #shortcuts-toggle blocks single-key shortcuts
  env.elements.get("shortcuts-toggle").checked = false;
  env.elements.get("shortcuts-toggle").dispatchEvent("change");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.ctrl.getSettings().shortcutsEnabled, false);
  env.win.dispatchEvent("keydown", { key: "1", target: { tagName: "BODY" } });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.ctrl.getSettings().shader, "custom");

  env.win.dispatchEvent("pagehide");
});

Deno.test("popup error banner starts hidden, surfaces real errors, clears on recovery, and suppresses whitespace-only messages", async () => {
  const env = createPopupEnv({
    cameraCaptureFactory: () => ({
      async startCamera() {
        return { ok: false, error: "   " };
      },
      async stop() {},
      getState: () => ({ active: false }),
      getFrame: () => null,
      async destroy() {},
    }),
  });
  await env.ctrl.init();

  assert.equal(env.elements.get("popup-error").hidden, true);
  assert.equal(env.elements.get("popup-error-text").textContent, "");
  assert.equal(env.elements.get("permission-setup-btn").hidden, true);

  await env.elements.get("test-cam-btn").dispatchEvent("click");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.elements.get("popup-error").hidden, true);
  assert.equal(env.elements.get("popup-error-text").textContent, "");

  await env.elements.get("custom-generate-btn").dispatchEvent("click");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.elements.get("popup-error").hidden, false);
  assert.match(env.elements.get("popup-error-text").textContent, /describe your avatar/i);

  await env.elements.get("custom-reset-glsl-btn").dispatchEvent("click");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.elements.get("popup-error").hidden, true);
  assert.equal(env.elements.get("popup-error-text").textContent, "");
  assert.equal(env.elements.get("permission-setup-btn").hidden, true);

  env.win.dispatchEvent("pagehide");

  const failEnv = createPopupEnv({
    engineFactory() {
      throw new Error("No WebGL2");
    },
  });
  await failEnv.ctrl.init();
  assert.equal(failEnv.elements.get("popup-error").hidden, false);
  assert.match(
    failEnv.elements.get("popup-error-text").textContent,
    /WebGL2 preview unavailable: No WebGL2/,
  );
  failEnv.win.dispatchEvent("pagehide");
});

Deno.test("popup distinguishes frozen live call status, frozen real camera passthrough, idle Avatar off, FROZEN vs OFF badge, and uninjected standalone pause", async () => {
  // 1. Live avatar call frozen
  {
    const env = createPopupEnv({
      initialStored: { ...DEFAULT_AVATAR_SETTINGS, enabled: true, paused: true, shader: "voice" },
      activeVideoSessions: 1,
      activeAudioPipelines: 1,
    });
    await env.ctrl.init();
    assert.match(env.elements.get("popup-status").textContent, /Feed frozen in call/i);
    assert.equal(
      env.elements.get("popup-status").textContent,
      "Feed frozen in call (Voice Orb) · 1 video · 1 audio",
    );
    assert.equal(env.elements.get("preview-paused-badge").hidden, false);
    assert.equal(env.elements.get("preview-paused-badge").textContent, "FROZEN");
    env.win.dispatchEvent("pagehide");
  }

  // 2. Real camera passthrough frozen
  {
    const env = createPopupEnv({
      initialStored: { ...DEFAULT_AVATAR_SETTINGS, enabled: false, paused: true },
      activeVideoSessions: 1,
      videoPassthroughActive: true,
    });
    await env.ctrl.init();
    assert.equal(env.elements.get("popup-status").textContent, "Live feed frozen (real camera)");
    assert.equal(env.elements.get("preview-paused-badge").textContent, "FROZEN");
    env.win.dispatchEvent("pagehide");
  }

  // 3. Idle disabled tab says "Avatar off on active tab" and shows "OFF" badge
  {
    const env = createPopupEnv({
      initialStored: { ...DEFAULT_AVATAR_SETTINGS, enabled: false, paused: false },
      activeVideoSessions: 0,
      activeAudioPipelines: 0,
    });
    await env.ctrl.init();
    assert.equal(env.elements.get("popup-status").textContent, "Avatar off on active tab");
    assert.equal(env.elements.get("preview-paused-badge").hidden, false);
    assert.equal(env.elements.get("preview-paused-badge").textContent, "OFF");
    env.win.dispatchEvent("pagehide");
  }

  // 4. Uninjected standalone preview toggles paused without throwing or showing live-call frozen status
  {
    const env = createPopupEnv({
      isActionPopup: false,
      uninjectedTab: true,
      initialStored: { ...DEFAULT_AVATAR_SETTINGS, enabled: true, paused: false },
    });
    await env.ctrl.init();
    env.elements.get("pause-btn").dispatchEvent("click");
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(env.ctrl.getSettings().paused, true);
    assert.equal(env.elements.get("preview-paused-badge").textContent, "FROZEN");
    assert.equal(
      /Feed frozen in call|Live feed frozen/i.test(env.elements.get("popup-status").textContent),
      false,
    );
    env.win.dispatchEvent("pagehide");
  }
});

Deno.test("popup routes rate-limit Switch Model CTA to options.html#llm-model-select", async () => {
  const env = createPopupEnv({
    initialLocal: {
      [LLM_CONFIG_STORAGE_KEY]: {
        provider: "gemini",
        endpointUrl: "https://generativelanguage.googleapis.com/v1beta",
        model: "gemini-3.5-flash-lite",
        apiKey: "gem-key",
      },
    },
    sendRuntimeMessage: async (msg) => {
      if (msg.type === "GENERATE_CUSTOM_SHADER") {
        return {
          ok: false,
          code: "RATE_LIMIT",
          limitReached: true,
          provider: "gemini",
          model: "gemini-3.5-flash-lite",
          error: "Rate limit exceeded (429): quota",
          sessionUsage: {
            totalRequests: 2,
            byModel: [
              {
                provider: "gemini",
                model: "gemini-3.5-flash-lite",
                requests: 2,
                succeeded: 1,
                rateLimited: 1,
                lastStatus: "rate_limited",
                lastLimitReason: "429",
                retryAfterSeconds: 30,
                lastRequestAt: 1,
              },
            ],
            lastRateLimited: null,
          },
        };
      }
      return { ok: true };
    },
  });
  await env.ctrl.init();

  const promptEl = env.elements.get("custom-prompt");
  promptEl.value = "Glowing owl";
  promptEl.dispatchEvent("input");
  await env.elements.get("custom-generate-btn").dispatchEvent("click");
  await new Promise((r) => setTimeout(r, 0));

  const setupBtn = env.elements.get("custom-setup-llm-btn");
  assert.equal(setupBtn.hidden, false);
  assert.equal(setupBtn.textContent, "Switch Model in LLM Setup");

  await setupBtn.dispatchEvent("click");
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(
    env.openedUrls.some((u) => u.endsWith("options.html#llm-model-select")),
    `Expected options.html#llm-model-select in ${JSON.stringify(env.openedUrls)}`,
  );

  env.win.dispatchEvent("pagehide");
});

Deno.test("popup #site-access-bar enables unlisted HTTPS sites synchronously, switches to Reload Tab, and guards double-taps", async () => {
  const granted = new Set();
  const reqCalls = [];
  let resolveReq = null;
  let reqMode = "resolve";
  const scripting = {
    async getRegisteredContentScripts() {
      return [];
    },
    async unregisterContentScripts() {},
    async registerContentScripts() {},
  };
  const permissions = {
    async contains({ origins }) {
      return origins.every((o) => granted.has(o));
    },
    request({ origins }) {
      reqCalls.push([...origins]);
      if (reqMode === "deferred") {
        return new Promise((resolve) => {
          resolveReq = resolve;
        });
      }
      if (reqMode === "deny") {
        return Promise.resolve(false);
      }
      for (const o of origins) granted.add(o);
      return Promise.resolve(true);
    },
  };

  // 1. Unpermitted unlisted HTTPS tab -> Enable -> grant -> Reload Tab -> reload
  {
    const env = createPopupEnv({
      isActionPopup: true,
      uninjectedTab: true,
      tabId: 42,
      tabUrl: "https://calls.example.com/room/7",
      permissions,
      scripting,
    });
    await env.ctrl.init();
    const bar = env.elements.get("site-access-bar");
    const btn = env.elements.get("site-access-btn");
    const status = env.elements.get("popup-status");

    assert.equal(bar.hidden, false);
    assert.equal(btn.textContent, "Enable on calls.example.com");
    assert.equal(status.textContent, "Site access not enabled for calls.example.com");

    // Double-click while pending triggers only one request synchronously
    reqMode = "deferred";
    const click1 = btn.dispatchEvent("click");
    assert.equal(reqCalls.length, 1);
    assert.deepEqual(reqCalls[0], ["https://calls.example.com/*"]);
    assert.equal(btn.disabled, true);
    btn.dispatchEvent("click");
    assert.equal(reqCalls.length, 1, "Double-tap must not fire duplicate permissions.request");

    granted.add("https://calls.example.com/*");
    resolveReq(true);
    await Promise.resolve(click1);
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));

    assert.equal(btn.disabled, false);
    assert.equal(btn.textContent, "Reload Tab");
    assert.equal(status.textContent, "Enabled for calls.example.com — reload tab to activate");

    // Second click reloads the tab
    await btn.dispatchEvent("click");
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(env.reloadedTabIds, [42]);
    assert.equal(status.textContent, "Reloading calls.example.com...");

    env.win.dispatchEvent("pagehide");
  }

  // 2. Denied prompt keeps enable mode and surfaces feedback
  {
    granted.clear();
    reqCalls.length = 0;
    reqMode = "deny";
    const env = createPopupEnv({
      isActionPopup: true,
      uninjectedTab: true,
      tabId: 43,
      tabUrl: "https://blocked.example.com/call",
      permissions,
      scripting,
    });
    await env.ctrl.init();
    const btn = env.elements.get("site-access-btn");
    assert.equal(btn.textContent, "Enable on blocked.example.com");
    await btn.dispatchEvent("click");
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(btn.disabled, false);
    assert.equal(btn.textContent, "Enable on blocked.example.com");
    assert.equal(env.elements.get("popup-error").hidden, false);
    assert.match(env.elements.get("popup-error-text").textContent, /denied/i);
    env.win.dispatchEvent("pagehide");
  }

  // 3. Already-permitted uninjected tab starts directly in Reload Tab mode
  {
    granted.add("https://permitted.example.com/*");
    const env = createPopupEnv({
      isActionPopup: true,
      uninjectedTab: true,
      tabId: 44,
      tabUrl: "https://permitted.example.com/meet",
      permissions,
      scripting,
    });
    await env.ctrl.init();
    assert.equal(env.elements.get("site-access-bar").hidden, false);
    assert.equal(env.elements.get("site-access-btn").textContent, "Reload Tab");
    assert.equal(
      env.elements.get("popup-status").textContent,
      "Reload permitted.example.com to activate avatar",
    );
    env.win.dispatchEvent("pagehide");
  }

  // 4. Injected, restricted, store, and standalone tabs keep #site-access-bar hidden
  for (
    const cfg of [
      { isActionPopup: true, uninjectedTab: false, tabUrl: "https://meet.google.com/abc" },
      { isActionPopup: true, uninjectedTab: true, tabUrl: "chrome://extensions" },
      {
        isActionPopup: true,
        uninjectedTab: true,
        tabUrl: "https://chromewebstore.google.com/detail/xyz",
      },
      { isActionPopup: false, uninjectedTab: true, tabUrl: "https://calls.example.com/room" },
    ]
  ) {
    const env = createPopupEnv({ ...cfg, permissions, scripting });
    await env.ctrl.init();
    assert.equal(
      env.elements.get("site-access-bar").hidden,
      true,
      `Expected #site-access-bar hidden for ${JSON.stringify(cfg)}`,
    );
    env.win.dispatchEvent("pagehide");
  }
});

Deno.test("Popup displays sleeping status on init and transitions refining -> sleeping -> generating via storage.onChanged", async () => {
  const env = createPopupEnv({
    initialLocal: {
      [LLM_CONFIG_STORAGE_KEY]: { provider: "openai", apiKey: "sk-test" },
      [CUSTOM_GEN_STATE_KEY]: {
        status: "sleeping",
        requestId: "req-sleep-1",
        attempt: 1,
        error: "",
        candidateGlsl: "",
        prompt: "Fox",
        updatedAt: 10,
      },
    },
  });

  await env.ctrl.init();
  assert.equal(env.elements.get("custom-gen-status").textContent, "Sleeping...");
  assert.equal(env.elements.get("custom-generate-btn").textContent, "Sleeping...");
  assert.equal(env.elements.get("custom-generate-btn").disabled, true);
  assert.equal(env.elements.get("custom-cancel-btn").hidden, false);

  const emitGenState = (status) => {
    env.triggerStorageChange({
      [CUSTOM_GEN_STATE_KEY]: {
        newValue: {
          status,
          requestId: "req-sleep-2",
          attempt: 1,
          error: "",
          candidateGlsl: "",
          prompt: "Fox",
          updatedAt: 20,
        },
      },
    });
  };

  emitGenState("refining");
  assert.equal(
    env.elements.get("custom-gen-status").textContent,
    "Refining avatar prompt for GLSL...",
  );
  assert.equal(env.elements.get("custom-generate-btn").textContent, "Refining...");

  emitGenState("sleeping");
  assert.equal(env.elements.get("custom-gen-status").textContent, "Sleeping...");
  assert.equal(env.elements.get("custom-generate-btn").textContent, "Sleeping...");

  emitGenState("generating");
  assert.equal(
    env.elements.get("custom-gen-status").textContent,
    "Generating GLSL shader via LLM...",
  );
  assert.equal(env.elements.get("custom-generate-btn").textContent, "Generating...");

  env.win.dispatchEvent("pagehide");
});

Deno.test("popup hydrates, persists, forwards, and syncs #custom-prompt-mode across storage changes and reset", async () => {
  const sentMessages = [];
  let failFirstCompile = true;
  const env = createPopupEnv({
    initialStored: {
      ...DEFAULT_AVATAR_SETTINGS,
      shader: "custom",
      custom: {
        ...DEFAULT_AVATAR_SETTINGS.custom,
        prompt: "Neon canyon",
        promptMode: "scene",
      },
    },
    initialLocal: {
      [LLM_CONFIG_STORAGE_KEY]: {
        provider: "openai",
        endpointUrl: "https://api.openai.com/v1",
        model: "gpt-6-luna",
        apiKey: "sk-test",
      },
    },
    customCompileHandler: () => {
      if (failFirstCompile) {
        failFirstCompile = false;
        return { ok: false, error: "syntax error" };
      }
      return { ok: true, error: null };
    },
    sendRuntimeMessage: async (msg) => {
      sentMessages.push(msg);
      if (msg.type === "GENERATE_CUSTOM_SHADER" || msg.type === "REPAIR_CUSTOM_SHADER") {
        return {
          ok: true,
          glsl:
            "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(1.0);}",
        };
      }
      return { ok: true };
    },
  });

  await env.ctrl.init();
  const modeEl = env.elements.get("custom-prompt-mode");
  assert.equal(modeEl.value, "scene");
  assert.equal(env.ctrl.getSettings().custom.promptMode, "scene");

  // Changing dropdown persists custom.promptMode
  modeEl.value = "character";
  modeEl.dispatchEvent("change");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.ctrl.getSettings().custom.promptMode, "character");
  assert.equal(env.syncMem.get(AVATAR_STORAGE_KEY)?.custom?.promptMode, "character");

  // Generating and compile-triggered repair both forward the currently selected promptMode
  modeEl.value = "scene";
  modeEl.dispatchEvent("change");
  await new Promise((r) => setTimeout(r, 0));
  await env.elements.get("custom-generate-btn").dispatchEvent("click");
  await new Promise((r) => setTimeout(r, 0));
  const genMsg = sentMessages.find((m) => m.type === "GENERATE_CUSTOM_SHADER");
  assert.ok(genMsg, "Expected GENERATE_CUSTOM_SHADER message");
  assert.equal(genMsg.promptMode, "scene");
  const repairMsg = sentMessages.find((m) => m.type === "REPAIR_CUSTOM_SHADER");
  assert.ok(repairMsg, "Expected REPAIR_CUSTOM_SHADER message");
  assert.equal(repairMsg.promptMode, "scene");

  // External storage.onChanged updates dropdown in sync
  env.triggerStorageChange({
    [AVATAR_STORAGE_KEY]: {
      newValue: {
        ...DEFAULT_AVATAR_SETTINGS,
        custom: { ...DEFAULT_AVATAR_SETTINGS.custom, promptMode: "character" },
        _updatedAt: 99,
      },
    },
  });
  assert.equal(modeEl.value, "character");

  // Set back to scene, then Reset Defaults returns dropdown to character
  modeEl.value = "scene";
  modeEl.dispatchEvent("change");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(modeEl.value, "scene");

  const resetBtn = env.elements.get("reset-defaults-btn");
  await resetBtn.dispatchEvent("click");
  await resetBtn.dispatchEvent("click");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(modeEl.value, "character");
  assert.equal(env.ctrl.getSettings().custom.promptMode, "character");

  env.win.dispatchEvent("pagehide");
});

Deno.test("popup starter chip click syncs and persists custom.promptMode", async () => {
  const env = createPopupEnv({
    initialStored: {
      ...DEFAULT_AVATAR_SETTINGS,
      shader: "custom",
      custom: {
        ...DEFAULT_AVATAR_SETTINGS.custom,
        promptMode: "character",
      },
    },
  });

  await env.ctrl.init();
  const presetsEl = env.elements.get("custom-presets");
  const promptEl = env.elements.get("custom-prompt");
  const modeEl = env.elements.get("custom-prompt-mode");

  const scenePrompt =
    "Synthwave desert canyon highway racing toward a glowing sliced sunset with neon grid floor and mountain peaks pulsing to voice";
  presetsEl.dispatchEvent("click", {
    target: {
      dataset: { prompt: scenePrompt, promptMode: "scene" },
      getAttribute: (name) =>
        name === "data-prompt" ? scenePrompt : name === "data-prompt-mode" ? "scene" : null,
    },
  });
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(promptEl.value, scenePrompt);
  assert.equal(modeEl.value, "scene");
  assert.equal(env.ctrl.getSettings().custom.promptMode, "scene");
  assert.equal(env.syncMem.get(AVATAR_STORAGE_KEY)?.custom?.promptMode, "scene");

  const charPrompt =
    "Geometric cybernetic neon fox mask floating in dark space, glowing cyan whiskers pulsing to voice";
  presetsEl.dispatchEvent("click", {
    target: {
      dataset: { prompt: charPrompt, promptMode: "character" },
      getAttribute: (name) =>
        name === "data-prompt" ? charPrompt : name === "data-prompt-mode" ? "character" : null,
    },
  });
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(promptEl.value, charPrompt);
  assert.equal(modeEl.value, "character");
  assert.equal(env.ctrl.getSettings().custom.promptMode, "character");
  assert.equal(env.syncMem.get(AVATAR_STORAGE_KEY)?.custom?.promptMode, "character");

  env.win.dispatchEvent("pagehide");
});
