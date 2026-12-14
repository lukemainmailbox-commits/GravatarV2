/**
 * @fileoverview Dependency-injected webcam capture controller for optional live
 * video input (`getUserMedia`), including camera device enumeration, hidden
 * `<video>` lifecycle management, and clean resource teardown.
 * @module camera-capture
 */

/**
 * Default video constraints used when requesting camera input.
 * @type {Readonly<{ width: { ideal: number }, height: { ideal: number }, facingMode: string }>}
 */
export const DEFAULT_VIDEO_CONSTRAINTS = {
  width: { ideal: 1280 },
  height: { ideal: 720 },
  facingMode: "user",
};

/**
 * Snapshot of the camera capture controller's current state.
 * @typedef {Object} CameraCaptureState
 * @property {boolean} active - `true` when a live camera stream is attached and playing.
 * @property {string} deviceId - Selected camera `deviceId` (empty string for default camera).
 * @property {string} label - Human-readable label of the active video track.
 * @property {string} status - User-facing status or error message.
 * @property {number} width - Current intrinsic video frame width in pixels (`0` until ready).
 * @property {number} height - Current intrinsic video frame height in pixels (`0` until ready).
 */

/**
 * Result returned by `startCamera`.
 * @typedef {{ ok: true, state: CameraCaptureState } | { ok: false, error: string }} CameraCaptureResult
 */

/**
 * Minimal HTMLVideoElement interface needed for camera playback and GPU upload.
 * @typedef {Object} CameraVideoLike
 * @property {MediaStream | null} srcObject
 * @property {boolean} muted
 * @property {boolean} playsInline
 * @property {boolean} autoplay
 * @property {number} readyState
 * @property {number} videoWidth
 * @property {number} videoHeight
 * @property {() => Promise<void> | void} play
 * @property {() => void} pause
 */

/**
 * Ready camera frame descriptor returned per animation frame for WebGL2 upload.
 * @typedef {Object} CameraFrame
 * @property {CameraVideoLike} video - Live video element containing the current frame.
 * @property {number} width - Intrinsic video width in pixels (`> 0`).
 * @property {number} height - Intrinsic video height in pixels (`> 0`).
 */

/**
 * Configuration and dependency-injection options for {@link createCameraCaptureController}.
 * @typedef {Object} CameraCaptureOptions
 * @property {MediaDevices | null} [mediaDevices] - Optional `MediaDevices` implementation (defaults to `navigator.mediaDevices`).
 * @property {(() => CameraVideoLike) | null} [createVideoElement] - Optional factory returning a `<video>`-like element for playback.
 * @property {(state: CameraCaptureState) => void} [onStateChange] - Callback invoked whenever camera capture state changes.
 * @property {(devices: MediaDeviceInfo[]) => void} [onDevicesChange] - Callback invoked with filtered `videoinput` devices.
 */

/**
 * Public API returned by {@link createCameraCaptureController}.
 * @typedef {Object} CameraCaptureController
 * @property {(deviceId?: string) => Promise<CameraCaptureResult>} startCamera - Starts optional live webcam capture.
 * @property {(reasonStatus?: string) => Promise<void>} stop - Stops all video tracks, detaches `<video>`, and resets state to off.
 * @property {() => Promise<MediaDeviceInfo[]>} refreshDevices - Re-enumerates available `videoinput` devices.
 * @property {() => CameraFrame | null} getFrame - Returns the current ready video frame, or `null` when off or not yet decoded.
 * @property {() => CameraCaptureState} getState - Returns a snapshot of the current camera state.
 * @property {() => Promise<void>} destroy - Detaches `devicechange` listeners and stops any active camera stream.
 */

/**
 * Translates browser camera capture exceptions into concise, user-facing messages.
 *
 * @param {unknown} err - Error thrown by `getUserMedia` or `video.play()`.
 * @returns {string} Friendly error message suitable for UI display.
 */
function formatCameraError(err) {
  if (!err || typeof err !== "object") return "Camera capture failed.";
  const errorObj = /** @type {{ name?: string, message?: string }} */ (err);
  const name = errorObj.name || "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Camera permission denied or blocked.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No camera device found.";
  }
  if (name === "NotReadableError" || name === "AbortError") {
    return "Selected camera is busy or unavailable.";
  }
  if (name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError") {
    return "Selected camera is unavailable or unsupported.";
  }
  return errorObj.message || "Camera capture failed.";
}

/**
 * Creates a default offscreen `<video>` element configured for muted inline
 * playback when running in a browser DOM environment.
 *
 * @returns {CameraVideoLike | null} Configured `<video>` element, or `null` outside a DOM.
 */
function defaultCreateVideoElement() {
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return null;
  }
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.autoplay = true;
  video.setAttribute("playsinline", "");
  return video;
}

/**
 * Creates a controller that manages optional live webcam capture, camera device
 * discovery, hidden `<video>` playback, and clean resource teardown.
 *
 * @param {CameraCaptureOptions} [options={}] - Dependency overrides and lifecycle callbacks.
 * @returns {CameraCaptureController} Camera capture controller instance.
 */
export function createCameraCaptureController(options = {}) {
  const mediaDevices =
    options.mediaDevices ??
    (typeof navigator !== "undefined" ? navigator.mediaDevices : null);
  const createVideoElement = options.createVideoElement ?? defaultCreateVideoElement;
  const onStateChange = options.onStateChange ?? (() => {});
  const onDevicesChange = options.onDevicesChange ?? (() => {});

  let active = false;
  let activeDeviceId = "";
  let label = "";
  let status = "Camera Off";
  /** @type {MediaStream | null} */
  let stream = null;
  /** @type {CameraVideoLike | null} */
  let videoEl = null;
  /** @type {MediaDeviceInfo[]} */
  let devices = [];

  /**
   * Returns an immutable snapshot of the controller's current state.
   *
   * @returns {CameraCaptureState} Current camera capture state.
   */
  function getState() {
    const width = videoEl && videoEl.videoWidth > 0 ? videoEl.videoWidth : 0;
    const height = videoEl && videoEl.videoHeight > 0 ? videoEl.videoHeight : 0;
    return {
      active: active && stream !== null && videoEl !== null,
      deviceId: activeDeviceId,
      label,
      status,
      width,
      height,
    };
  }

  /** Notifies the `onStateChange` subscriber with the latest state snapshot. */
  function emitState() {
    onStateChange(getState());
  }

  /**
   * Enumerates available video input devices (`kind === "videoinput"`) and
   * notifies `onDevicesChange`.
   *
   * @returns {Promise<MediaDeviceInfo[]>} Filtered list of video input devices.
   */
  async function refreshDevices() {
    if (!mediaDevices || typeof mediaDevices.enumerateDevices !== "function") {
      return devices;
    }
    try {
      const all = await mediaDevices.enumerateDevices();
      devices = all.filter((d) => d.kind === "videoinput");
      onDevicesChange(devices);
    } catch {
      // Ignore device enumeration errors in restricted contexts
    }
    return devices;
  }

  const handleDeviceChange = () => {
    refreshDevices();
  };

  if (mediaDevices && typeof mediaDevices.addEventListener === "function") {
    mediaDevices.addEventListener("devicechange", handleDeviceChange);
  }

  /**
   * Stops any active camera stream, detaches the `<video>` element, and resets
   * state to off. Idempotent.
   *
   * @param {string} [reasonStatus="Camera Off"] - Status label to report after stopping.
   * @returns {Promise<void>}
   */
  async function stop(reasonStatus = "Camera Off") {
    const prevStream = stream;
    const prevVideo = videoEl;

    stream = null;
    active = false;
    label = "";
    status = reasonStatus;

    if (prevVideo) {
      try {
        if (typeof prevVideo.pause === "function") {
          prevVideo.pause();
        }
      } catch {
        // Ignore pause errors on detached video
      }
      prevVideo.srcObject = null;
    }

    if (prevStream) {
      for (const track of prevStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore already-stopped track errors
        }
      }
    }

    emitState();
  }

  /**
   * Starts capturing video from the user's webcam or a specific camera device.
   * Never requests audio tracks so microphone capture remains independent.
   *
   * @param {string} [deviceId=""] - Optional exact `MediaDeviceInfo.deviceId` to capture.
   * @returns {Promise<CameraCaptureResult>} Result indicating success or a user-facing error.
   */
  async function startCamera(deviceId = "") {
    await stop();
    if (!mediaDevices || typeof mediaDevices.getUserMedia !== "function") {
      status = "Camera input not supported in this browser.";
      emitState();
      return { ok: false, error: status };
    }

    const video = videoEl ?? createVideoElement();
    if (!video) {
      status = "Video playback element is unavailable.";
      emitState();
      return { ok: false, error: status };
    }
    videoEl = video;

    /** @type {MediaTrackConstraints} */
    const videoConstraints = deviceId
      ? {
          width: { ideal: DEFAULT_VIDEO_CONSTRAINTS.width.ideal },
          height: { ideal: DEFAULT_VIDEO_CONSTRAINTS.height.ideal },
          deviceId: { exact: deviceId },
        }
      : {
          width: { ideal: DEFAULT_VIDEO_CONSTRAINTS.width.ideal },
          height: { ideal: DEFAULT_VIDEO_CONSTRAINTS.height.ideal },
          facingMode: DEFAULT_VIDEO_CONSTRAINTS.facingMode,
        };

    try {
      const nextStream = await mediaDevices.getUserMedia({
        video: videoConstraints,
        audio: false,
      });

      const videoTracks = nextStream.getVideoTracks();
      if (!videoTracks || videoTracks.length === 0) {
        for (const t of nextStream.getTracks()) t.stop();
        const msg = "No camera video track available.";
        status = msg;
        emitState();
        return { ok: false, error: msg };
      }

      video.muted = true;
      video.playsInline = true;
      video.autoplay = true;
      if (typeof video.setAttribute === "function") {
        video.setAttribute("muted", "");
        video.setAttribute("playsinline", "");
      }
      video.srcObject = nextStream;

      try {
        await video.play();
      } catch (playErr) {
        for (const t of nextStream.getTracks()) t.stop();
        video.srcObject = null;
        throw playErr;
      }

      const videoTrack = videoTracks[0];
      const trackLabel = videoTrack?.label || "Camera";

      stream = nextStream;
      active = true;
      activeDeviceId = deviceId;
      label = trackLabel;
      status = `Camera: ${trackLabel}`;

      if (videoTrack && typeof videoTrack.addEventListener === "function") {
        videoTrack.addEventListener("ended", () => {
          if (stream === nextStream) {
            stop("Camera source ended");
          }
        });
      }

      emitState();
      await refreshDevices();
      return { ok: true, state: getState() };
    } catch (err) {
      const msg = formatCameraError(err);
      status = msg;
      emitState();
      return { ok: false, error: msg };
    }
  }

  /**
   * Returns the active `<video>` element and its intrinsic dimensions when a
   * decoded frame is ready (`readyState >= 2` and non-zero dimensions), or
   * `null` when camera capture is off or still warming up.
   *
   * @returns {CameraFrame | null} Ready frame descriptor for GPU texture upload, or `null`.
   */
  function getFrame() {
    if (!active || !stream || !videoEl) {
      return null;
    }
    if (videoEl.readyState < 2 || videoEl.videoWidth <= 0 || videoEl.videoHeight <= 0) {
      return null;
    }
    return {
      video: videoEl,
      width: videoEl.videoWidth,
      height: videoEl.videoHeight,
    };
  }

  /**
   * Removes the `devicechange` event listener and tears down any active stream.
   *
   * @returns {Promise<void>}
   */
  async function destroy() {
    if (mediaDevices && typeof mediaDevices.removeEventListener === "function") {
      mediaDevices.removeEventListener("devicechange", handleDeviceChange);
    }
    await stop();
  }

  return {
    startCamera,
    stop,
    refreshDevices,
    getFrame,
    getState,
    destroy,
  };
}
