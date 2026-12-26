import { createAvatarAudioPipeline } from "./avatar-audio-pipeline.js";
import { createAvatarEngine } from "./avatar-engine.js";
import { DEFAULT_VIDEO_CONSTRAINTS } from "./camera-gpu.js";
import {
  DEFAULT_AVATAR_SETTINGS,
  mergeAvatarSettings,
  resolveAvatarDimensions,
  sanitizeAvatarSettings,
} from "./avatar-settings.js";

/**
 * Virtual camera `deviceId` exposed in `enumerateDevices()`.
 * @type {string}
 */
export const VIRTUAL_CAMERA_ID = "shader-avatar-cam";

/**
 * Virtual camera label shown in browser video-call device pickers.
 * @type {string}
 */
export const VIRTUAL_CAMERA_LABEL = "Shader Avatar Camera";

/**
 * Virtual microphone `deviceId` exposed in `enumerateDevices()`.
 * @type {string}
 */
export const VIRTUAL_MIC_ID = "shader-avatar-mic";

/**
 * Virtual microphone label shown in browser video-call device pickers.
 * @type {string}
 */
export const VIRTUAL_MIC_LABEL = "Shader Avatar Mic";

/**
 * Virtual device `groupId` exposed in `enumerateDevices()`.
 * @type {string}
 */
export const VIRTUAL_GROUP_ID = "shader-avatar-group";

/**
 * @typedef {import("./avatar-settings.js").AvatarSettings} AvatarSettings
 * @typedef {import("./avatar-audio-pipeline.js").AvatarAudioPipeline} AvatarAudioPipeline
 * @typedef {import("./avatar-engine.js").AvatarEngine} AvatarEngine
 */

/**
 * @typedef {Object} AvatarBridgeStatus
 * @property {boolean} installed
 * @property {boolean} enabled
 * @property {boolean} paused
 * @property {string} shader
 * @property {number} activeVideoSessions
 * @property {number} activeAudioPipelines
 * @property {boolean} videoPassthroughActive
 * @property {boolean} cameraLayerRunning
 * @property {boolean} audioReactiveRunning
 * @property {string} audioContextState
 * @property {string | null} lastCameraError
 * @property {string | null} lastAudioError
 * @property {string | null} lastShaderError
 * @property {string | null} audioWarning
 */

/**
 * Configuration options for {@link createAvatarMediaBridge}.
 * @typedef {Object} AvatarMediaBridgeOptions
 * @property {MediaDevices} mediaDevices - Target `navigator.mediaDevices` object to wrap.
 * @property {Document | null} [doc] - Optional `Document` for creating offscreen `<canvas>`/`<video>` elements.
 * @property {typeof AudioContext | null} [AudioContextClass] - Optional `AudioContext` constructor.
 * @property {((canvas: any, opts: any) => AvatarEngine) | null} [createEngine] - Optional engine factory.
 * @property {((stream: MediaStream, opts: any) => AvatarAudioPipeline) | null} [createAudioPipeline] - Optional audio pipeline factory.
 * @property {(() => any) | null} [createVideoElement] - Optional `<video>` factory.
 * @property {(() => any) | null} [createCanvasElement] - Optional `<canvas>` factory.
 * @property {typeof MediaStream | null} [MediaStreamClass] - Optional `MediaStream` constructor.
 * @property {Partial<AvatarSettings>} [initialSettings] - Initial avatar settings.
 * @property {string | null} [initialCustomShader] - Optional initial custom GLSL fragment shader.
 * @property {((status: AvatarBridgeStatus) => void) | null} [onStatus] - Optional status change callback.
 */

/**
 * Extracts a constraint string from raw string, string[], or `{ exact, ideal }` forms.
 * @param {unknown} raw
 * @returns {string | null}
 */
function extractConstraintValue(raw) {
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw)) {
    return typeof raw[0] === "string" ? raw[0] : null;
  }
  if (raw && typeof raw === "object") {
    const obj = /** @type {Record<string, unknown>} */ (raw);
    if (typeof obj.exact === "string") return obj.exact;
    if (typeof obj.ideal === "string") return obj.ideal;
    if (Array.isArray(obj.exact) && typeof obj.exact[0] === "string") return obj.exact[0];
    if (Array.isArray(obj.ideal) && typeof obj.ideal[0] === "string") return obj.ideal[0];
  }
  return null;
}

/**
 * Extracts a requested `deviceId` / `sourceId` string from a `MediaTrackConstraints`
 * or boolean track constraint, handling `deviceId`, `sourceId`, `mandatory`,
 * `advanced`, and `optional` forms.
 *
 * @param {boolean | MediaTrackConstraints | undefined | null} trackConstraint
 * @returns {string | null}
 */
export function extractRequestedDeviceId(trackConstraint) {
  if (!trackConstraint || typeof trackConstraint !== "object") {
    return null;
  }
  const c = /** @type {Record<string, any>} */ (trackConstraint);
  const direct = extractConstraintValue(c.deviceId) ?? extractConstraintValue(c.sourceId);
  if (direct) return direct;

  if (c.mandatory && typeof c.mandatory === "object") {
    const mId = extractConstraintValue(c.mandatory.deviceId) ??
      extractConstraintValue(c.mandatory.sourceId);
    if (mId) return mId;
  }

  for (const listKey of ["advanced", "optional"]) {
    if (Array.isArray(c[listKey])) {
      for (const item of c[listKey]) {
        if (item && typeof item === "object") {
          const found = extractConstraintValue(item.deviceId) ??
            extractConstraintValue(item.sourceId);
          if (found) return found;
        }
      }
    }
  }

  return null;
}

/**
 * Strips virtual `deviceId`, `sourceId`, and `groupId` fields from a plain
 * constraint object recursively across `mandatory`, `advanced`, and `optional`.
 *
 * @param {Record<string, any>} obj
 * @param {string} virtualId
 * @returns {Record<string, any> | null} Cleaned object, or `null` if empty.
 */
function stripVirtualFieldsFromObject(obj, virtualId) {
  /** @type {Record<string, any>} */
  const clone = { ...obj };

  const devVal = extractConstraintValue(clone.deviceId);
  if (devVal === virtualId) delete clone.deviceId;

  const srcVal = extractConstraintValue(clone.sourceId);
  if (srcVal === virtualId) delete clone.sourceId;

  const grpVal = extractConstraintValue(clone.groupId);
  if (grpVal === VIRTUAL_GROUP_ID) delete clone.groupId;

  if (clone.mandatory && typeof clone.mandatory === "object") {
    const cleanedMandatory = stripVirtualFieldsFromObject(clone.mandatory, virtualId);
    if (cleanedMandatory) {
      clone.mandatory = cleanedMandatory;
    } else {
      delete clone.mandatory;
    }
  }

  for (const listKey of ["advanced", "optional"]) {
    if (Array.isArray(clone[listKey])) {
      const cleanedList = clone[listKey]
        .map((item) =>
          item && typeof item === "object" ? stripVirtualFieldsFromObject(item, virtualId) : null
        )
        .filter(Boolean);
      if (cleanedList.length > 0) {
        clone[listKey] = cleanedList;
      } else {
        delete clone[listKey];
      }
    }
  }

  return Object.keys(clone).length > 0 ? clone : null;
}

/**
 * Removes virtual `deviceId`, `sourceId`, and `groupId` constraints so forwarding
 * the constraint to the browser's real `getUserMedia` never throws `OverconstrainedError`.
 *
 * @param {boolean | MediaTrackConstraints} trackConstraint
 * @param {string} virtualId
 * @returns {boolean | MediaTrackConstraints}
 */
export function stripVirtualDeviceId(trackConstraint, virtualId) {
  if (!trackConstraint || typeof trackConstraint !== "object") {
    return trackConstraint;
  }
  const cleaned = stripVirtualFieldsFromObject(
    /** @type {Record<string, any>} */ (trackConstraint),
    virtualId,
  );
  return cleaned ?? true;
}

/**
 * Determines whether a `getUserMedia` request should intercept the video track.
 *
 * @param {MediaStreamConstraints | undefined | null} constraints
 * @param {AvatarSettings} settings
 * @returns {boolean}
 */
export function shouldInterceptVideo(constraints, settings) {
  if (!constraints || !constraints.video) return false;
  if (extractRequestedDeviceId(constraints.video) === VIRTUAL_CAMERA_ID) {
    return Boolean(settings.enabled);
  }
  return settings.interceptMode === "replace";
}

/**
 * Determines whether a `getUserMedia` request should intercept the audio track.
 *
 * @param {MediaStreamConstraints | undefined | null} constraints
 * @param {AvatarSettings} settings
 * @returns {boolean}
 */
export function shouldInterceptAudio(constraints, settings) {
  if (!constraints || !constraints.audio) return false;
  if (extractRequestedDeviceId(constraints.audio) === VIRTUAL_MIC_ID) {
    return Boolean(settings.enabled);
  }
  if (settings.interceptMode !== "replace") return false;
  if (!settings.enabled) return true;
  return Boolean(settings.audio.reactive || settings.audio.mode !== "passthrough");
}

/**
 * Returns true if a `getUserMedia` error is a constraint/device mismatch suitable
 * for retrying with relaxed default constraints.
 *
 * @param {unknown} err
 * @returns {boolean}
 */
function isConstraintRetryError(err) {
  if (err instanceof TypeError) return true;
  if (!err || typeof err !== "object") return false;
  const name = /** @type {{ name?: string }} */ (err).name || "";
  return (
    name === "OverconstrainedError" ||
    name === "ConstraintNotSatisfiedError" ||
    name === "NotFoundError" ||
    name === "DevicesNotFoundError"
  );
}

/**
 * Converts an unknown error to a concise message string.
 * @param {unknown} err
 * @param {string} fallback
 * @returns {string}
 */
function toErrorMessage(err, fallback) {
  if (!err) return fallback;
  if (typeof err === "string") return err;
  if (typeof err === "object" && "message" in err && err.message) {
    const name = "name" in err && err.name ? `${err.name}: ` : "";
    return `${name}${err.message}`;
  }
  return fallback;
}

/**
 * Safely stops all tracks in a `MediaStream` and pauses/detaches an optional `<video>`.
 *
 * @param {MediaStream | null} stream
 * @param {any | null} [videoEl=null]
 * @returns {void}
 */
function teardownHardwareStream(stream, videoEl = null) {
  if (videoEl) {
    try {
      if (typeof videoEl.pause === "function") videoEl.pause();
      videoEl.srcObject = null;
      if (typeof videoEl.remove === "function") videoEl.remove();
    } catch {
      // Ignore video cleanup errors
    }
  }
  if (stream && typeof stream.getTracks === "function") {
    for (const track of stream.getTracks()) {
      try {
        track.stop();
      } catch {
        // Ignore track stop errors
      }
    }
  }
}

/**
 * Wraps an array of tracks into a `MediaStream` using `StreamCtor` when available
 * or a lightweight test-compatible stream object.
 *
 * @param {typeof MediaStream | undefined | null} StreamCtor
 * @param {MediaStreamTrack[]} tracks
 * @returns {MediaStream}
 */
function createTrackStream(StreamCtor, tracks) {
  if (StreamCtor) {
    return new StreamCtor(tracks);
  }
  return /** @type {MediaStream} */ (/** @type {unknown} */ ({
    getTracks: () => [...tracks],
    getVideoTracks: () => tracks.filter((t) => t.kind === "video"),
    getAudioTracks: () => tracks.filter((t) => t.kind === "audio"),
    addTrack: (t) => tracks.push(t),
  }));
}

function isSandboxDocument(doc) {
  if (!doc) return false;
  try {
    if (doc.documentElement?.getAttribute?.("data-shader-avatar-app") === "true") {
      return true;
    }
    if (
      typeof doc.querySelector === "function" &&
      doc.querySelector('meta[name="shader-avatar-sandbox"][content="true"]')
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function hasLabeledDevice(devices, kind) {
  return devices.some(
    (d) => d && d.kind === kind && typeof d.label === "string" && d.label.trim().length > 0,
  );
}

function createVirtualDeviceInfo(deviceId, groupId, kind, label) {
  const isInput = kind === "audioinput" || kind === "videoinput";
  const InputCtor = isInput && typeof globalThis.InputDeviceInfo === "function"
    ? globalThis.InputDeviceInfo
    : null;
  const BaseCtor = typeof globalThis.MediaDeviceInfo === "function"
    ? globalThis.MediaDeviceInfo
    : null;
  const proto = InputCtor?.prototype ?? BaseCtor?.prototype ?? Object.prototype;
  const device = Object.create(proto);
  /** @type {PropertyDescriptorMap} */
  const props = {
    deviceId: { value: deviceId, enumerable: true, configurable: true },
    groupId: { value: groupId, enumerable: true, configurable: true },
    kind: { value: kind, enumerable: true, configurable: true },
    label: { value: label, enumerable: true, configurable: true },
    toJSON: {
      value() {
        return {
          deviceId: this.deviceId,
          groupId: this.groupId,
          kind: this.kind,
          label: this.label,
        };
      },
      enumerable: false,
      configurable: true,
      writable: true,
    },
  };
  if (InputCtor) {
    props.getCapabilities = {
      value() {
        return { deviceId, groupId };
      },
      enumerable: false,
      configurable: true,
      writable: true,
    };
  }
  Object.defineProperties(device, props);
  return /** @type {MediaDeviceInfo} */ (device);
}

/**
 * Installs a virtual camera + microphone avatar bridge on `mediaDevices`.
 *
 * @param {AvatarMediaBridgeOptions} options
 */
export function createAvatarMediaBridge(options) {
  const mediaDevices = options.mediaDevices;
  if (!mediaDevices || typeof mediaDevices.getUserMedia !== "function") {
    throw new Error("Valid navigator.mediaDevices implementation is required.");
  }

  const doc = options.doc !== undefined
    ? options.doc
    : (typeof document !== "undefined" ? document : null);
  const engineFactory = options.createEngine ?? createAvatarEngine;
  const pipelineFactory = options.createAudioPipeline ?? createAvatarAudioPipeline;
  const StreamCtor = options.MediaStreamClass ?? globalThis.MediaStream;

  const rawGetUserMedia = mediaDevices.getUserMedia.bind(mediaDevices);
  const rawEnumerateDevices = typeof mediaDevices.enumerateDevices === "function"
    ? mediaDevices.enumerateDevices.bind(mediaDevices)
    : null;

  let settings = sanitizeAvatarSettings(options.initialSettings ?? DEFAULT_AVATAR_SETTINGS);
  let customShaderSource = typeof options.initialCustomShader === "string"
    ? options.initialCustomShader
    : "";
  let installed = true;
  let hasServedVirtualVideo = false;
  /** @type {string | null} */
  let lastCameraError = null;
  /** @type {string | null} */
  let lastAudioError = null;
  /** @type {string | null} */
  let lastShaderError = null;
  /** @type {string | null} */
  let audioWarning = null;

  /**
   * @typedef {Object} VideoSession
   * @property {any} canvas
   * @property {AvatarEngine} engine
   * @property {MediaStream} outStream
   * @property {MediaStreamTrack | null} outTrack
   * @property {boolean | MediaTrackConstraints} originalVideoConstraint
   * @property {boolean} closed
   * @property {() => void} dispose
   */

  /** @type {Set<VideoSession>} */
  const videoSessions = new Set();

  /** @type {Set<{ pipeline: AvatarAudioPipeline, outTrack: MediaStreamTrack | null, dispose: () => Promise<void> }>} */
  const audioSessions = new Set();

  /** @type {AvatarAudioPipeline | null} */
  let primaryAudioPipeline = null;

  /** @type {any | null} */
  let hiddenHost = null;

  /** @type {MediaStream | null} */
  let sharedCamStream = null;
  /** @type {any | null} */
  let sharedCamVideo = null;
  /** @type {any | null} */
  let sharedCamTrack = null;
  let sharedCamDeviceId = "";
  let sharedCamPending = false;
  let sharedCamDirty = false;
  let sharedCamReady = false;
  /** @type {Array<() => void>} */
  let sharedCamCleanupFns = [];

  /**
   * Mounts offscreen `<canvas>` / `<video>` elements inside a tiny in-viewport
   * visually-hidden DOM container so Chromium/WebKit do not cull or throttle
   * `captureStream()` or `<video>` frame decoding, re-attaching if an SPA clears
   * the document root.
   *
   * @param {any} el
   * @returns {void}
   */
  function mountHiddenElement(el) {
    if (!doc || !el) return;
    const root = doc.body || doc.documentElement;
    if (!root || typeof root.appendChild !== "function") return;
    try {
      const hostDisconnected = Boolean(hiddenHost && hiddenHost.isConnected === false);
      if ((!hiddenHost || hostDisconnected) && typeof doc.createElement === "function") {
        hiddenHost = doc.createElement("div");
        if (typeof hiddenHost.setAttribute === "function") {
          hiddenHost.setAttribute("aria-hidden", "true");
          hiddenHost.setAttribute("data-shader-avatar-host", "true");
        }
        if (hiddenHost.style) {
          hiddenHost.style.position = "fixed";
          hiddenHost.style.left = "0px";
          hiddenHost.style.top = "0px";
          hiddenHost.style.width = "2px";
          hiddenHost.style.height = "2px";
          hiddenHost.style.opacity = "0.001";
          hiddenHost.style.pointerEvents = "none";
          hiddenHost.style.overflow = "hidden";
          hiddenHost.style.zIndex = "-1";
        }
        root.appendChild(hiddenHost);
      }
      if (hiddenHost && typeof hiddenHost.appendChild === "function") {
        hiddenHost.appendChild(el);
      }
    } catch {
      // Ignore DOM mounting restrictions
    }
  }

  function createOffscreenCanvas(width, height) {
    if (options.createCanvasElement) {
      const c = options.createCanvasElement();
      c.width = width;
      c.height = height;
      mountHiddenElement(c);
      return c;
    }
    if (!doc) {
      throw new Error("Document is unavailable to create avatar canvas.");
    }
    const c = doc.createElement("canvas");
    c.width = width;
    c.height = height;
    mountHiddenElement(c);
    return c;
  }

  function createHiddenVideo() {
    const v = options.createVideoElement ? options.createVideoElement() : (() => {
      if (!doc) {
        throw new Error("Document is unavailable to create camera video element.");
      }
      return doc.createElement("video");
    })();
    v.muted = true;
    v.playsInline = true;
    v.autoplay = true;
    if (typeof v.setAttribute === "function") {
      v.setAttribute("muted", "");
      v.setAttribute("playsinline", "");
    }
    mountHiddenElement(v);
    return v;
  }

  function computeAudioWarning() {
    if (settings.enabled && settings.audio.mode === "mute" && audioSessions.size === 0) {
      return "Mute (Standby) is selected, but no microphone stream is intercepted on this call.";
    }
    return null;
  }

  /** @returns {AvatarBridgeStatus} */
  function getStatus() {
    const cameraLayerRunning = Boolean(
      sharedCamStream &&
        (!sharedCamTrack || sharedCamTrack.readyState !== "ended"),
    );
    const hasLivePipeline = Boolean(primaryAudioPipeline && !primaryAudioPipeline.isDisposed());
    const audioContextState = hasLivePipeline
      ? String(primaryAudioPipeline?.getContextState?.() ?? "running")
      : "none";
    const pipelineMuted = hasLivePipeline && typeof primaryAudioPipeline?.isMuted === "function"
      ? primaryAudioPipeline.isMuted()
      : settings.audio.mode === "mute";
    const activeShaderAudioEnabled = settings[settings.shader]?.audioReactive !== false;
    const audioReactiveRunning = Boolean(
      settings.enabled &&
        !settings.paused &&
        hasLivePipeline &&
        settings.audio.reactive &&
        activeShaderAudioEnabled &&
        !pipelineMuted &&
        audioContextState === "running",
    );
    audioWarning = computeAudioWarning();
    return {
      installed,
      enabled: settings.enabled,
      paused: settings.paused,
      shader: settings.shader,
      activeVideoSessions: videoSessions.size,
      activeAudioPipelines: audioSessions.size,
      videoPassthroughActive: Boolean(!settings.enabled && videoSessions.size > 0),
      cameraLayerRunning,
      audioReactiveRunning,
      audioContextState,
      lastCameraError,
      lastAudioError,
      lastShaderError,
      audioWarning,
    };
  }

  function emitStatus() {
    if (typeof options.onStatus === "function") {
      try {
        options.onStatus(getStatus());
      } catch {
        // Never allow status listener exceptions to break media capture
      }
    }
  }

  function getActiveAudioReader() {
    return settings.enabled && primaryAudioPipeline && !primaryAudioPipeline.isDisposed()
      ? primaryAudioPipeline.readSamples
      : null;
  }

  function syncAudioReaderAcrossVideos() {
    const reader = getActiveAudioReader();
    for (const session of videoSessions) {
      session.engine.setAudioReader(reader);
    }
  }

  /**
   * Acquires a physical camera stream with constraint sanitization and
   * `OverconstrainedError` fallback to `DEFAULT_VIDEO_CONSTRAINTS` / `true`.
   *
   * @param {boolean | MediaTrackConstraints} videoConstraint
   * @returns {Promise<MediaStream>}
   */
  async function acquirePhysicalCameraStream(videoConstraint) {
    const cleanedVideo = stripVirtualDeviceId(videoConstraint, VIRTUAL_CAMERA_ID);
    const primaryConstraint = cleanedVideo === true
      ? { ...DEFAULT_VIDEO_CONSTRAINTS }
      : cleanedVideo;
    /** @type {MediaStream} */
    let camStream;
    try {
      camStream = await rawGetUserMedia({
        video: primaryConstraint || { ...DEFAULT_VIDEO_CONSTRAINTS },
        audio: false,
      });
    } catch (err) {
      if (!isConstraintRetryError(err)) {
        throw err;
      }
      try {
        camStream = await rawGetUserMedia({
          video: { ...DEFAULT_VIDEO_CONSTRAINTS },
          audio: false,
        });
      } catch (fallbackErr) {
        if (!isConstraintRetryError(fallbackErr)) {
          throw fallbackErr;
        }
        camStream = await rawGetUserMedia({ video: true, audio: false });
      }
    }

    const tracks = typeof camStream?.getVideoTracks === "function"
      ? camStream.getVideoTracks()
      : [];
    if (!tracks || tracks.length === 0) {
      teardownHardwareStream(camStream);
      throw new Error("No camera video track available.");
    }
    return camStream;
  }

  /**
   * Acquires a physical microphone stream with constraint sanitization and
   * `OverconstrainedError` fallback to `{ audio: true, video: false }`.
   *
   * @param {boolean | MediaTrackConstraints} audioConstraint
   * @returns {Promise<MediaStream>}
   */
  async function acquirePhysicalMicStream(audioConstraint) {
    const cleanedAudio = stripVirtualDeviceId(audioConstraint, VIRTUAL_MIC_ID);
    const desiredAudioDeviceId = typeof settings.audio.deviceId === "string"
      ? settings.audio.deviceId.trim()
      : "";
    /** @type {boolean | MediaTrackConstraints} */
    let effectiveAudio = cleanedAudio || true;
    if (desiredAudioDeviceId) {
      effectiveAudio = typeof cleanedAudio === "object" && cleanedAudio !== null
        ? { ...cleanedAudio, deviceId: { exact: desiredAudioDeviceId } }
        : { deviceId: { exact: desiredAudioDeviceId } };
    }
    /** @type {MediaStream} */
    let micStream;
    try {
      micStream = await rawGetUserMedia({
        audio: effectiveAudio,
        video: false,
      });
    } catch (err) {
      if (!isConstraintRetryError(err)) {
        throw err;
      }
      micStream = await rawGetUserMedia({ audio: true, video: false });
    }

    const tracks = typeof micStream?.getAudioTracks === "function"
      ? micStream.getAudioTracks()
      : [];
    if (!tracks || tracks.length === 0) {
      teardownHardwareStream(micStream);
      throw new Error("No microphone audio track available.");
    }
    return micStream;
  }

  /**
   * Returns true if `videoEl` has decoded video pixels ready for GPU upload.
   * @param {any} videoEl
   * @returns {boolean}
   */
  function isVideoFrameReady(videoEl) {
    if (!videoEl) return false;
    if (typeof videoEl.readyState === "number") {
      return (
        videoEl.readyState >= 2 &&
        (videoEl.videoWidth ?? 0) > 0 &&
        (videoEl.videoHeight ?? 0) > 0
      );
    }
    return true;
  }

  function bindSharedCameraToSessions() {
    const target = sharedCamStream && sharedCamVideo && sharedCamReady ? sharedCamVideo : null;
    for (const session of videoSessions) {
      session.engine.setCameraVideo(target);
    }
  }

  function teardownSharedCamera() {
    for (const cleanup of sharedCamCleanupFns) {
      try {
        cleanup();
      } catch {
        // Ignore listener cleanup errors
      }
    }
    sharedCamCleanupFns = [];
    teardownHardwareStream(sharedCamStream, sharedCamVideo);
    sharedCamStream = null;
    sharedCamVideo = null;
    sharedCamTrack = null;
    sharedCamDeviceId = "";
    sharedCamReady = false;
    bindSharedCameraToSessions();
    emitStatus();
  }

  function needsPhysicalCamera() {
    return Boolean(videoSessions.size > 0 && (!settings.enabled || settings.camera.enabled));
  }

  /**
   * Coordinates a single shared physical webcam stream across all active
   * `VideoSession`s, handling rapid toggles via `sharedCamDirty` re-sync,
   * frame-readiness gating, and hardware track `ended`/`mute` events.
   *
   * @param {boolean | MediaTrackConstraints} [videoConstraintHint=true]
   * @param {MediaStream | null} [preAcquiredCamStream=null]
   * @returns {Promise<void>}
   */
  async function syncSharedCamera(videoConstraintHint = true, preAcquiredCamStream = null) {
    const desiredDeviceId = typeof settings.camera.deviceId === "string"
      ? settings.camera.deviceId.trim()
      : "";
    const wantsCamera = needsPhysicalCamera();

    if (!wantsCamera) {
      lastCameraError = null;
      if (preAcquiredCamStream) teardownHardwareStream(preAcquiredCamStream);
      if (sharedCamPending) {
        sharedCamDirty = true;
      } else if (sharedCamStream || sharedCamVideo) {
        teardownSharedCamera();
      }
      return;
    }

    if (sharedCamStream && sharedCamDeviceId !== desiredDeviceId) {
      teardownSharedCamera();
    }

    if (sharedCamPending) {
      sharedCamDirty = true;
      if (preAcquiredCamStream && preAcquiredCamStream !== sharedCamStream) {
        teardownHardwareStream(preAcquiredCamStream);
      }
      return;
    }

    if (sharedCamStream) {
      if (preAcquiredCamStream && preAcquiredCamStream !== sharedCamStream) {
        teardownHardwareStream(preAcquiredCamStream);
      }
      bindSharedCameraToSessions();
      return;
    }

    sharedCamPending = true;
    sharedCamDirty = false;
    let localPreStream = preAcquiredCamStream;

    try {
      do {
        sharedCamDirty = false;
        const stillWants = needsPhysicalCamera();
        if (!stillWants) {
          if (localPreStream) {
            teardownHardwareStream(localPreStream);
            localPreStream = null;
          }
          if (sharedCamStream || sharedCamVideo) {
            teardownSharedCamera();
          }
          continue;
        }

        const targetDeviceId = typeof settings.camera.deviceId === "string"
          ? settings.camera.deviceId.trim()
          : "";
        if (sharedCamStream) {
          if (sharedCamDeviceId === targetDeviceId) {
            if (localPreStream && localPreStream !== sharedCamStream) {
              teardownHardwareStream(localPreStream);
              localPreStream = null;
            }
            bindSharedCameraToSessions();
            continue;
          }
          teardownSharedCamera();
        }
        /** @type {boolean | MediaTrackConstraints} */
        const constraintToUse = targetDeviceId
          ? {
            width: DEFAULT_VIDEO_CONSTRAINTS.width,
            height: DEFAULT_VIDEO_CONSTRAINTS.height,
            deviceId: { exact: targetDeviceId },
          }
          : videoConstraintHint;

        const camStream = localPreStream ?? await acquirePhysicalCameraStream(constraintToUse);
        localPreStream = null;

        const postAcquireWants = needsPhysicalCamera();
        const postAcquireDeviceId = typeof settings.camera.deviceId === "string"
          ? settings.camera.deviceId.trim()
          : "";
        if (!postAcquireWants || postAcquireDeviceId !== targetDeviceId) {
          teardownHardwareStream(camStream);
          sharedCamDirty = true;
          continue;
        }

        const videoEl = createHiddenVideo();
        videoEl.muted = true;
        videoEl.playsInline = true;
        videoEl.autoplay = true;
        if (typeof videoEl.setAttribute === "function") {
          videoEl.setAttribute("muted", "");
          videoEl.setAttribute("playsinline", "");
        }
        videoEl.srcObject = camStream;
        if (typeof videoEl.play === "function") {
          await videoEl.play();
        }

        const postPlayWants = needsPhysicalCamera();
        const postPlayDeviceId = typeof settings.camera.deviceId === "string"
          ? settings.camera.deviceId.trim()
          : "";
        if (!postPlayWants || postPlayDeviceId !== targetDeviceId) {
          teardownHardwareStream(camStream, videoEl);
          sharedCamDirty = true;
          continue;
        }

        const vTrack = camStream.getVideoTracks()[0] ?? null;
        sharedCamStream = camStream;
        sharedCamVideo = videoEl;
        sharedCamTrack = vTrack;
        sharedCamDeviceId = targetDeviceId;
        lastCameraError = null;

        if (vTrack && typeof vTrack.addEventListener === "function") {
          const onTrackEnded = () => {
            if (sharedCamStream === camStream) {
              lastCameraError = "Camera source ended.";
              teardownSharedCamera();
            }
          };
          const onTrackMute = () => {
            if (sharedCamStream === camStream) {
              emitStatus();
            }
          };
          vTrack.addEventListener("ended", onTrackEnded);
          vTrack.addEventListener("mute", onTrackMute);
          vTrack.addEventListener("unmute", onTrackMute);
          sharedCamCleanupFns.push(() => {
            vTrack.removeEventListener?.("ended", onTrackEnded);
            vTrack.removeEventListener?.("mute", onTrackMute);
            vTrack.removeEventListener?.("unmute", onTrackMute);
          });
        }

        if (isVideoFrameReady(videoEl)) {
          sharedCamReady = true;
          bindSharedCameraToSessions();
        } else {
          sharedCamReady = false;
          const onFrameReady = () => {
            if (sharedCamVideo === videoEl && !sharedCamReady && isVideoFrameReady(videoEl)) {
              sharedCamReady = true;
              bindSharedCameraToSessions();
              emitStatus();
            }
          };
          if (typeof videoEl.addEventListener === "function") {
            videoEl.addEventListener("loadeddata", onFrameReady);
            videoEl.addEventListener("playing", onFrameReady);
            videoEl.addEventListener("canplay", onFrameReady);
            sharedCamCleanupFns.push(() => {
              videoEl.removeEventListener?.("loadeddata", onFrameReady);
              videoEl.removeEventListener?.("playing", onFrameReady);
              videoEl.removeEventListener?.("canplay", onFrameReady);
            });
          } else {
            sharedCamReady = true;
            bindSharedCameraToSessions();
          }
        }
        emitStatus();
      } while (sharedCamDirty);
    } catch (err) {
      if (localPreStream) {
        teardownHardwareStream(localPreStream);
        localPreStream = null;
      }
      const errName = err && typeof err === "object" && "name" in err ? String(err.name) : "";
      const isPermDenied = errName === "NotAllowedError" || errName === "PermissionDeniedError";
      const baseMsg = toErrorMessage(err, "Camera capture failed.");
      lastCameraError = isPermDenied && !settings.enabled
        ? "Allow camera access on this tab to switch to real webcam (permission required)"
        : isPermDenied
        ? `${baseMsg} (user gesture or camera permission required)`
        : baseMsg;
      teardownSharedCamera();
    } finally {
      sharedCamPending = false;
    }
  }

  /**
   * Starts a virtual video avatar session backed by an offscreen WebGL2 canvas.
   * Does not block `getUserMedia()` on physical camera warm-up or `videoEl.play()`.
   *
   * @param {boolean | MediaTrackConstraints} videoConstraint
   * @param {MediaStream | null} [preAcquiredCamStream=null]
   * @returns {Promise<VideoSession>}
   */
  async function createVideoSession(videoConstraint, preAcquiredCamStream = null) {
    const dims = resolveAvatarDimensions(settings.resolution);
    const canvas = createOffscreenCanvas(dims.width, dims.height);
    const reader = getActiveAudioReader();

    const engine = engineFactory(canvas, {
      initialSettings: settings,
      initialCustomShader: customShaderSource,
      audioReader: reader,
      doc,
      autoSizeCanvas: true,
      onContextLost(reason) {
        lastShaderError = reason || "WebGL2 context lost; fell back to Voice Orb.";
        settings = mergeAvatarSettings(settings, { shader: "voice" });
        emitStatus();
      },
    });

    /** @type {VideoSession} */
    const session = {
      canvas,
      engine,
      outStream: /** @type {MediaStream} */ (/** @type {unknown} */ (null)),
      outTrack: null,
      originalVideoConstraint: videoConstraint,
      closed: false,
      dispose() {
        if (session.closed) return;
        session.closed = true;
        videoSessions.delete(session);
        session.engine.setCameraVideo(null);
        session.engine.dispose();
        if (session.canvas && typeof session.canvas.remove === "function") {
          try {
            session.canvas.remove();
          } catch {
            // Ignore DOM removal errors
          }
        }
        if (videoSessions.size === 0) {
          teardownSharedCamera();
        } else {
          emitStatus();
        }
      },
    };

    videoSessions.add(session);
    if (sharedCamStream && sharedCamVideo && sharedCamReady) {
      session.engine.setCameraVideo(sharedCamVideo);
    }
    // Kick off physical camera acquisition asynchronously so getUserMedia() never stalls
    void syncSharedCamera(videoConstraint, preAcquiredCamStream);

    engine.start();
    const outStream = engine.captureStream(settings.fps);
    session.outStream = outStream;
    const tracks = outStream.getVideoTracks();
    const outTrack = tracks.length > 0 ? tracks[0] : null;
    session.outTrack = outTrack;

    if (outTrack && typeof outTrack.stop === "function") {
      const origStop = outTrack.stop.bind(outTrack);
      outTrack.stop = () => {
        try {
          origStop();
        } finally {
          session.dispose();
        }
      };
    }

    hasServedVirtualVideo = true;
    emitStatus();
    return session;
  }

  /**
   * Starts a virtual audio pipeline wrapping the real microphone stream.
   *
   * @param {boolean | MediaTrackConstraints} audioConstraint
   * @param {MediaStream | null} [preAcquiredMicStream=null]
   */
  async function createAudioSession(audioConstraint, preAcquiredMicStream = null) {
    let micStream = preAcquiredMicStream;
    try {
      if (!micStream) {
        micStream = await acquirePhysicalMicStream(audioConstraint);
      } else {
        const tracks = typeof micStream.getAudioTracks === "function"
          ? micStream.getAudioTracks()
          : [];
        if (!tracks || tracks.length === 0) {
          teardownHardwareStream(micStream);
          throw new Error("No microphone audio track available.");
        }
      }
    } catch (err) {
      lastAudioError = toErrorMessage(err, "Microphone capture failed.");
      emitStatus();
      throw err;
    }

    /** @type {AvatarAudioPipeline} */
    let pipeline;
    let entryDisposed = false;
    /** @type {{ pipeline: AvatarAudioPipeline, outTrack: MediaStreamTrack | null, dispose: () => Promise<void> }} */
    const entry = {
      get pipeline() {
        return pipeline;
      },
      outTrack: null,
      async dispose() {
        if (entryDisposed) return;
        entryDisposed = true;
        audioSessions.delete(entry);
        await pipeline.dispose();
        if (primaryAudioPipeline === pipeline) {
          let nextLive = null;
          for (const candidate of audioSessions) {
            if (!candidate.pipeline.isDisposed()) {
              nextLive = candidate.pipeline;
              break;
            }
          }
          primaryAudioPipeline = nextLive;
          syncAudioReaderAcrossVideos();
        }
        emitStatus();
      },
    };

    try {
      pipeline = pipelineFactory(micStream, {
        AudioContextClass: options.AudioContextClass,
        MediaStreamClass: StreamCtor,
        mode: settings.audio.mode,
        bypassed: !settings.enabled,
        ownsInputTracks: true,
        onStateChange() {
          emitStatus();
        },
        onEnded() {
          void entry.dispose();
        },
        onDispose() {
          void entry.dispose();
        },
      });
    } catch (err) {
      teardownHardwareStream(micStream);
      lastAudioError = toErrorMessage(err, "Audio pipeline initialization failed.");
      emitStatus();
      throw err;
    }

    lastAudioError = null;
    const outTrack = pipeline.getOutputTrack();
    entry.outTrack = outTrack;

    audioSessions.add(entry);
    if (!primaryAudioPipeline || primaryAudioPipeline.isDisposed()) {
      primaryAudioPipeline = pipeline;
      syncAudioReaderAcrossVideos();
    }

    if (options.createAudioPipeline && outTrack && typeof outTrack.stop === "function") {
      const origStop = outTrack.stop.bind(outTrack);
      outTrack.stop = () => {
        try {
          origStop();
        } finally {
          void entry.dispose();
        }
      };
    }

    emitStatus();
    return entry;
  }

  /**
   * Wrapped `navigator.mediaDevices.enumerateDevices()` appending the virtual
   * avatar camera and microphone entries when the avatar bridge is enabled.
   *
   * @returns {Promise<MediaDeviceInfo[]>}
   */
  async function enumerateDevices() {
    const baseDevices = rawEnumerateDevices ? await rawEnumerateDevices() : [];
    const list = Array.isArray(baseDevices) ? [...baseDevices] : [];

    if (!settings.enabled || isSandboxDocument(doc)) {
      return list;
    }

    const hasVirtualCam = list.some((d) => d && d.deviceId === VIRTUAL_CAMERA_ID);
    const hasVirtualMic = list.some((d) => d && d.deviceId === VIRTUAL_MIC_ID);
    // Withhold labeled virtual devices while real entries of that kind are still
    // unlabeled so browser permission detection isn't broken before labels unlock;
    // expose virtual camera once served because privacy mode keeps the real webcam closed.
    const hasBaseCam = list.some((d) => d && d.kind === "videoinput");
    const hasBaseMic = list.some((d) => d && d.kind === "audioinput");
    const canExposeVirtualCam = !hasBaseCam ||
      hasServedVirtualVideo ||
      hasLabeledDevice(list, "videoinput");
    const canExposeVirtualMic = !hasBaseMic || hasLabeledDevice(list, "audioinput");

    if (!hasVirtualCam && canExposeVirtualCam) {
      list.push(
        createVirtualDeviceInfo(
          VIRTUAL_CAMERA_ID,
          VIRTUAL_GROUP_ID,
          "videoinput",
          VIRTUAL_CAMERA_LABEL,
        ),
      );
    }

    if (!hasVirtualMic && canExposeVirtualMic) {
      list.push(
        createVirtualDeviceInfo(
          VIRTUAL_MIC_ID,
          VIRTUAL_GROUP_ID,
          "audioinput",
          VIRTUAL_MIC_LABEL,
        ),
      );
    }

    return list;
  }

  /**
   * Wrapped `navigator.mediaDevices.getUserMedia(constraints)` routing
   * intercepted video/audio tracks through the GLSL avatar engine and audio
   * pipeline.
   *
   * @param {MediaStreamConstraints} [constraints={}]
   * @returns {Promise<MediaStream>}
   */
  async function getUserMedia(constraints = {}) {
    if (isSandboxDocument(doc)) {
      return rawGetUserMedia(constraints);
    }
    const interceptVideo = shouldInterceptVideo(constraints, settings);
    const interceptAudio = shouldInterceptAudio(constraints, settings);

    if (!interceptVideo && !interceptAudio) {
      return rawGetUserMedia(constraints);
    }

    /** @type {MediaStreamTrack[]} */
    const combinedTracks = [];

    /** @type {Awaited<ReturnType<typeof createAudioSession>> | null} */
    let createdAudio = null;
    /** @type {VideoSession | null} */
    let createdVideo = null;
    /** @type {MediaStream | null} */
    let preCamStream = null;
    /** @type {MediaStream | null} */
    let preMicStream = null;

    try {
      // Acquire combined { audio, video } in a single prompt when both physical mic
      // and physical camera are needed simultaneously (and no shared cam is already active).
      if (
        interceptAudio &&
        interceptVideo &&
        constraints.audio &&
        constraints.video &&
        (!settings.enabled || settings.camera.enabled) &&
        !sharedCamStream
      ) {
        const cleanedAudio = stripVirtualDeviceId(constraints.audio, VIRTUAL_MIC_ID);
        const cleanedVideo = stripVirtualDeviceId(constraints.video, VIRTUAL_CAMERA_ID);
        const desiredAudioDeviceId = typeof settings.audio.deviceId === "string"
          ? settings.audio.deviceId.trim()
          : "";
        const audioReq = desiredAudioDeviceId
          ? (typeof cleanedAudio === "object" && cleanedAudio !== null
            ? { ...cleanedAudio, deviceId: { exact: desiredAudioDeviceId } }
            : { deviceId: { exact: desiredAudioDeviceId } })
          : (cleanedAudio || true);
        const devId = typeof settings.camera.deviceId === "string"
          ? settings.camera.deviceId.trim()
          : "";
        const videoReq = devId
          ? {
            width: DEFAULT_VIDEO_CONSTRAINTS.width,
            height: DEFAULT_VIDEO_CONSTRAINTS.height,
            deviceId: { exact: devId },
          }
          : (cleanedVideo === true
            ? { ...DEFAULT_VIDEO_CONSTRAINTS }
            : (cleanedVideo || { ...DEFAULT_VIDEO_CONSTRAINTS }));
        try {
          const combinedPhysical = await rawGetUserMedia({
            audio: audioReq,
            video: videoReq,
          });
          const aTracks = typeof combinedPhysical.getAudioTracks === "function"
            ? combinedPhysical.getAudioTracks()
            : [];
          const vTracks = typeof combinedPhysical.getVideoTracks === "function"
            ? combinedPhysical.getVideoTracks()
            : [];
          if (aTracks.length > 0) preMicStream = createTrackStream(StreamCtor, aTracks);
          if (vTracks.length > 0) preCamStream = createTrackStream(StreamCtor, vTracks);
        } catch (combinedErr) {
          if (!isConstraintRetryError(combinedErr)) {
            throw combinedErr;
          }
          // Fall back to independent audio/video fallback acquisition below
        }
      }

      // Handle non-intercepted side if a combined { video, audio } request only intercepts one
      if (constraints.audio && !interceptAudio) {
        const passthroughAudioStream = await rawGetUserMedia({
          audio: constraints.audio,
          video: false,
        });
        for (const t of passthroughAudioStream.getAudioTracks()) {
          combinedTracks.push(t);
        }
      } else if (interceptAudio && constraints.audio) {
        createdAudio = await createAudioSession(constraints.audio, preMicStream);
        preMicStream = null;
        if (createdAudio.outTrack) {
          combinedTracks.push(createdAudio.outTrack);
        }
      }

      if (constraints.video && !interceptVideo) {
        const passthroughVideoStream = await rawGetUserMedia({
          video: constraints.video,
          audio: false,
        });
        for (const t of passthroughVideoStream.getVideoTracks()) {
          combinedTracks.push(t);
        }
      } else if (interceptVideo && constraints.video) {
        createdVideo = await createVideoSession(constraints.video, preCamStream);
        preCamStream = null;
        if (createdVideo.outTrack) {
          combinedTracks.push(createdVideo.outTrack);
        }
      }

      return createTrackStream(StreamCtor, combinedTracks);
    } catch (err) {
      if (preMicStream) teardownHardwareStream(preMicStream);
      if (preCamStream) teardownHardwareStream(preCamStream);
      if (createdVideo) createdVideo.dispose();
      if (createdAudio) await createdAudio.dispose();
      for (const t of combinedTracks) {
        try {
          t.stop();
        } catch {
          // Ignore cleanup errors
        }
      }
      throw err;
    }
  }

  /**
   * Updates avatar settings live (including mid-call shader switching, palette
   * changes, audio mode changes, disabling active sessions, and lazy hardware
   * camera start/stop).
   *
   * @param {unknown} patch
   * @returns {Promise<AvatarSettings>}
   */
  async function updateSettings(patch) {
    const prevEnabled = settings.enabled;
    settings = mergeAvatarSettings(settings, patch);

    for (const entry of audioSessions) {
      if (!settings.enabled) {
        entry.pipeline.setBypass?.(true);
        entry.pipeline.setMode(settings.audio.mode);
      } else {
        entry.pipeline.setMode(settings.audio.mode);
        entry.pipeline.setBypass?.(false);
      }
    }
    if (
      settings.enabled &&
      settings.audio.reactive &&
      settings.interceptMode === "replace" &&
      videoSessions.size > 0 &&
      audioSessions.size === 0
    ) {
      try {
        await createAudioSession(true);
      } catch {
        // Error recorded in lastAudioError; keep video avatar active
      }
    }
    syncAudioReaderAcrossVideos();

    for (const session of videoSessions) {
      session.engine.setSettings(settings);
    }
    if (videoSessions.size > 0) {
      const firstSession = videoSessions.values().next().value;
      await syncSharedCamera(firstSession?.originalVideoConstraint ?? true);
    }

    emitStatus();
    if (
      prevEnabled !== settings.enabled &&
      typeof mediaDevices.dispatchEvent === "function" &&
      typeof Event === "function"
    ) {
      try {
        mediaDevices.dispatchEvent(new Event("devicechange"));
      } catch {
        // Ignore EventTarget dispatch errors on minimal mediaDevices mocks
      }
    }
    return getSettings();
  }

  /**
   * Hot-swaps the custom GLSL fragment shader across all active video sessions.
   *
   * @param {string} glslSource
   * @returns {{ ok: boolean, error: string | null }}
   */
  function updateCustomShader(glslSource) {
    const nextSource = typeof glslSource === "string" ? glslSource : "";
    customShaderSource = nextSource;
    /** @type {string | null} */
    let firstError = null;
    for (const session of videoSessions) {
      if (typeof session.engine.setCustomShader === "function") {
        const res = session.engine.setCustomShader(nextSource);
        if (res && !res.ok && !firstError) {
          firstError = res.error || "Custom shader compilation failed.";
        }
      }
    }
    lastShaderError = firstError;
    emitStatus();
    return { ok: firstError === null, error: firstError };
  }

  /** @returns {AvatarSettings} */
  function getSettings() {
    return sanitizeAvatarSettings(settings);
  }

  /**
   * Restores the original `mediaDevices.getUserMedia` and `enumerateDevices`
   * methods and disposes all active sessions.
   *
   * @returns {Promise<void>}
   */
  async function uninstall() {
    if (!installed) return;
    installed = false;
    hasServedVirtualVideo = false;
    mediaDevices.getUserMedia = rawGetUserMedia;
    if (rawEnumerateDevices) {
      mediaDevices.enumerateDevices = rawEnumerateDevices;
    }

    for (const session of [...videoSessions]) {
      session.dispose();
    }
    for (const entry of [...audioSessions]) {
      await entry.dispose();
    }
    emitStatus();
  }

  // Install wrappers on mediaDevices
  mediaDevices.getUserMedia = getUserMedia;
  if (rawEnumerateDevices) {
    mediaDevices.enumerateDevices = enumerateDevices;
  }
  emitStatus();

  return {
    getSettings,
    updateSettings,
    updateCustomShader,
    getStatus,
    uninstall,
  };
}
