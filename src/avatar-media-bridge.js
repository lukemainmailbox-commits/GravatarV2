/**
 * @fileoverview Dependency-injected `navigator.mediaDevices` virtual avatar
 * bridge for WebRTC video calls. Wraps `enumerateDevices()` and `getUserMedia()`
 * to route outgoing video through the WebGL2 **Voice Orb** / **Singularity**
 * engine and outgoing microphone audio through {@link createAvatarAudioPipeline},
 * coordinating separate `{ video }` and `{ audio }` calls via a shared per-tab
 * audio analyzer bus.
 * @module avatar-media-bridge
 */

import { createAvatarAudioPipeline } from "./avatar-audio-pipeline.js";
import { createAvatarEngine } from "./avatar-engine.js";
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
export const VIRTUAL_CAMERA_LABEL = "Shader Avatar Camera (Voice Orb / Singularity)";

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
 * @typedef {import("./avatar-settings.js").AvatarSettings} AvatarSettings
 * @typedef {import("./avatar-audio-pipeline.js").AvatarAudioPipeline} AvatarAudioPipeline
 * @typedef {import("./avatar-engine.js").AvatarEngine} AvatarEngine
 */

/**
 * @typedef {Object} AvatarBridgeStatus
 * @property {boolean} installed
 * @property {boolean} enabled
 * @property {string} shader
 * @property {number} activeVideoSessions
 * @property {number} activeAudioPipelines
 * @property {boolean} cameraLayerRunning
 * @property {boolean} audioReactiveRunning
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
 * @property {((status: AvatarBridgeStatus) => void) | null} [onStatus] - Optional status change callback.
 */

/**
 * Extracts a requested `deviceId` string from a `MediaTrackConstraints` or
 * boolean track constraint, handling string, `{ exact }`, `{ ideal }`, and
 * array forms.
 *
 * @param {boolean | MediaTrackConstraints | undefined | null} trackConstraint
 * @returns {string | null}
 */
export function extractRequestedDeviceId(trackConstraint) {
  if (!trackConstraint || typeof trackConstraint !== "object") {
    return null;
  }
  const raw = /** @type {any} */ (trackConstraint.deviceId);
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw)) {
    return typeof raw[0] === "string" ? raw[0] : null;
  }
  if (raw && typeof raw === "object") {
    if (typeof raw.exact === "string") return raw.exact;
    if (typeof raw.ideal === "string") return raw.ideal;
    if (Array.isArray(raw.exact) && typeof raw.exact[0] === "string") return raw.exact[0];
    if (Array.isArray(raw.ideal) && typeof raw.ideal[0] === "string") return raw.ideal[0];
  }
  return null;
}

/**
 * Removes a virtual `deviceId` from a track constraint so forwarding the
 * constraint to the browser's real `getUserMedia` never throws
 * `OverconstrainedError`.
 *
 * @param {boolean | MediaTrackConstraints} trackConstraint
 * @param {string} virtualId
 * @returns {boolean | MediaTrackConstraints}
 */
export function stripVirtualDeviceId(trackConstraint, virtualId) {
  if (!trackConstraint || typeof trackConstraint !== "object") {
    return trackConstraint;
  }
  if (extractRequestedDeviceId(trackConstraint) !== virtualId) {
    return trackConstraint;
  }
  const clone = { ...trackConstraint };
  delete clone.deviceId;
  return Object.keys(clone).length > 0 ? clone : true;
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
    return true;
  }
  return Boolean(settings.enabled && settings.interceptMode === "replace");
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
    return true;
  }
  if (!settings.enabled) return false;
  return Boolean(settings.audio.reactive || settings.audio.mode !== "passthrough");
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
  let installed = true;

  /**
   * @typedef {Object} VideoSession
   * @property {any} canvas
   * @property {AvatarEngine} engine
   * @property {MediaStream} outStream
   * @property {MediaStreamTrack | null} outTrack
   * @property {boolean | MediaTrackConstraints} originalVideoConstraint
   * @property {MediaStream | null} hardwareCamStream
   * @property {any | null} hardwareCamVideo
   * @property {boolean} hardwareCamPending
   * @property {boolean} closed
   * @property {() => Promise<void>} syncCamera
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

  /**
   * Mounts offscreen `<canvas>` / `<video>` elements inside a tiny visually-hidden
   * DOM container so WebKit/Safari does not throttle detached `captureStream()` or
   * `<video>` decoding.
   *
   * @param {any} el
   * @returns {void}
   */
  function mountHiddenElement(el) {
    if (!doc || !el) return;
    const root = doc.body || doc.documentElement;
    if (!root || typeof root.appendChild !== "function") return;
    try {
      if (!hiddenHost && typeof doc.createElement === "function") {
        hiddenHost = doc.createElement("div");
        if (typeof hiddenHost.setAttribute === "function") {
          hiddenHost.setAttribute("aria-hidden", "true");
          hiddenHost.setAttribute("data-shader-avatar-host", "true");
        }
        if (hiddenHost.style) {
          hiddenHost.style.position = "fixed";
          hiddenHost.style.left = "-9999px";
          hiddenHost.style.top = "-9999px";
          hiddenHost.style.width = "1px";
          hiddenHost.style.height = "1px";
          hiddenHost.style.opacity = "0.001";
          hiddenHost.style.pointerEvents = "none";
          hiddenHost.style.overflow = "hidden";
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
    const v = options.createVideoElement
      ? options.createVideoElement()
      : (() => {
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

  /** @returns {AvatarBridgeStatus} */
  function getStatus() {
    let cameraLayerRunning = false;
    for (const s of videoSessions) {
      if (s.hardwareCamStream) {
        cameraLayerRunning = true;
        break;
      }
    }
    return {
      installed,
      enabled: settings.enabled,
      shader: settings.shader,
      activeVideoSessions: videoSessions.size,
      activeAudioPipelines: audioSessions.size,
      cameraLayerRunning,
      audioReactiveRunning: Boolean(primaryAudioPipeline && !primaryAudioPipeline.isDisposed()),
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

  function syncAudioReaderAcrossVideos() {
    const reader = primaryAudioPipeline && !primaryAudioPipeline.isDisposed()
      ? primaryAudioPipeline.readSamples
      : null;
    for (const session of videoSessions) {
      session.engine.setAudioReader(reader);
    }
  }

  /**
   * Starts a virtual video avatar session backed by an offscreen WebGL2 canvas.
   *
   * @param {boolean | MediaTrackConstraints} videoConstraint
   * @returns {Promise<VideoSession>}
   */
  async function createVideoSession(videoConstraint) {
    const dims = resolveAvatarDimensions(settings.resolution);
    const canvas = createOffscreenCanvas(dims.width, dims.height);
    const reader = primaryAudioPipeline && !primaryAudioPipeline.isDisposed()
      ? primaryAudioPipeline.readSamples
      : null;

    const engine = engineFactory(canvas, {
      initialSettings: settings,
      audioReader: reader,
      doc,
      autoSizeCanvas: true,
    });

    /** @type {VideoSession} */
    const session = {
      canvas,
      engine,
      outStream: /** @type {MediaStream} */ (/** @type {unknown} */ (null)),
      outTrack: null,
      originalVideoConstraint: videoConstraint,
      hardwareCamStream: null,
      hardwareCamVideo: null,
      hardwareCamPending: false,
      closed: false,
      async syncCamera() {
        if (session.closed) return;
        const wantsCamera = Boolean(settings.camera.enabled);

        if (!wantsCamera) {
          if (session.hardwareCamStream || session.hardwareCamVideo) {
            teardownHardwareStream(session.hardwareCamStream, session.hardwareCamVideo);
            session.hardwareCamStream = null;
            session.hardwareCamVideo = null;
            session.engine.setCameraVideo(null);
            emitStatus();
          }
          return;
        }

        if (session.hardwareCamStream || session.hardwareCamPending) {
          return;
        }

        session.hardwareCamPending = true;
        try {
          const cleanedVideo = stripVirtualDeviceId(
            session.originalVideoConstraint,
            VIRTUAL_CAMERA_ID
          );
          const camStream = await rawGetUserMedia({
            video: cleanedVideo || true,
            audio: false,
          });
          if (session.closed || !settings.camera.enabled) {
            teardownHardwareStream(camStream);
            return;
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
          if (session.closed || !settings.camera.enabled) {
            teardownHardwareStream(camStream, videoEl);
            return;
          }
          session.hardwareCamStream = camStream;
          session.hardwareCamVideo = videoEl;
          session.engine.setCameraVideo(videoEl);
          emitStatus();
        } catch {
          // If camera access is denied or unavailable, keep rendering pure shader avatar
          session.engine.setCameraVideo(null);
        } finally {
          session.hardwareCamPending = false;
        }
      },
      dispose() {
        if (session.closed) return;
        session.closed = true;
        videoSessions.delete(session);
        teardownHardwareStream(session.hardwareCamStream, session.hardwareCamVideo);
        session.hardwareCamStream = null;
        session.hardwareCamVideo = null;
        session.engine.setCameraVideo(null);
        session.engine.dispose();
        if (session.canvas && typeof session.canvas.remove === "function") {
          try {
            session.canvas.remove();
          } catch {
            // Ignore DOM removal errors
          }
        }
        emitStatus();
      },
    };

    videoSessions.add(session);
    await session.syncCamera();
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

    emitStatus();
    return session;
  }

  /**
   * Starts a virtual audio pipeline wrapping the real microphone stream.
   *
   * @param {boolean | MediaTrackConstraints} audioConstraint
   */
  async function createAudioSession(audioConstraint) {
    const cleanedAudio = stripVirtualDeviceId(audioConstraint, VIRTUAL_MIC_ID);
    const micStream = await rawGetUserMedia({
      audio: cleanedAudio || true,
      video: false,
    });

    const pipeline = pipelineFactory(micStream, {
      AudioContextClass: options.AudioContextClass,
      mode: settings.audio.mode,
      ownsInputTracks: true,
    });

    const outTrack = pipeline.getOutputTrack();
    const entry = {
      pipeline,
      outTrack,
      async dispose() {
        if (!audioSessions.has(entry)) return;
        audioSessions.delete(entry);
        await pipeline.dispose();
        if (primaryAudioPipeline === pipeline) {
          const nextEntry = audioSessions.values().next().value ?? null;
          primaryAudioPipeline = nextEntry ? nextEntry.pipeline : null;
          syncAudioReaderAcrossVideos();
        }
        emitStatus();
      },
    };

    audioSessions.add(entry);
    primaryAudioPipeline = pipeline;
    syncAudioReaderAcrossVideos();

    if (outTrack && typeof outTrack.stop === "function") {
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
   * avatar camera and microphone entries.
   *
   * @returns {Promise<MediaDeviceInfo[]>}
   */
  async function enumerateDevices() {
    const baseDevices = rawEnumerateDevices ? await rawEnumerateDevices() : [];
    const list = Array.isArray(baseDevices) ? [...baseDevices] : [];

    const hasVirtualCam = list.some((d) => d && d.deviceId === VIRTUAL_CAMERA_ID);
    const hasVirtualMic = list.some((d) => d && d.deviceId === VIRTUAL_MIC_ID);

    if (!hasVirtualCam) {
      list.push(
        /** @type {MediaDeviceInfo} */ ({
          deviceId: VIRTUAL_CAMERA_ID,
          groupId: "shader-avatar-group",
          kind: "videoinput",
          label: VIRTUAL_CAMERA_LABEL,
          toJSON() {
            return {
              deviceId: this.deviceId,
              groupId: this.groupId,
              kind: this.kind,
              label: this.label,
            };
          },
        })
      );
    }

    if (!hasVirtualMic) {
      list.push(
        /** @type {MediaDeviceInfo} */ ({
          deviceId: VIRTUAL_MIC_ID,
          groupId: "shader-avatar-group",
          kind: "audioinput",
          label: VIRTUAL_MIC_LABEL,
          toJSON() {
            return {
              deviceId: this.deviceId,
              groupId: this.groupId,
              kind: this.kind,
              label: this.label,
            };
          },
        })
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

    try {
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
        createdAudio = await createAudioSession(constraints.audio);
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
        createdVideo = await createVideoSession(constraints.video);
        if (createdVideo.outTrack) {
          combinedTracks.push(createdVideo.outTrack);
        }
      }

      if (StreamCtor) {
        return new StreamCtor(combinedTracks);
      }

      // Fallback minimal stream when MediaStream constructor is unavailable in unit tests
      return /** @type {MediaStream} */ (/** @type {unknown} */ ({
        getTracks: () => [...combinedTracks],
        getVideoTracks: () => combinedTracks.filter((t) => t.kind === "video"),
        getAudioTracks: () => combinedTracks.filter((t) => t.kind === "audio"),
        addTrack: (t) => combinedTracks.push(t),
      }));
    } catch (err) {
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
   * changes, audio mode changes, and lazy hardware camera start/stop).
   *
   * @param {unknown} patch
   * @returns {Promise<AvatarSettings>}
   */
  async function updateSettings(patch) {
    settings = mergeAvatarSettings(settings, patch);

    for (const entry of audioSessions) {
      entry.pipeline.setMode(settings.audio.mode);
    }
    syncAudioReaderAcrossVideos();

    const camSyncPromises = [];
    for (const session of videoSessions) {
      session.engine.setSettings(settings);
      camSyncPromises.push(session.syncCamera());
    }
    await Promise.all(camSyncPromises);

    emitStatus();
    return getSettings();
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
    getStatus,
    uninstall,
  };
}
