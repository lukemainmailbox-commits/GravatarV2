/**
 * @fileoverview Dependency-injected Web Audio capture controller for sampling
 * microphone/loopback input devices (`getUserMedia`) and browser tab/system
 * audio (`getDisplayMedia`), including device enumeration and lifecycle cleanup.
 * @module audio-capture
 */

import { ANALYSER_CONFIG } from "./audio-analysis.js";
export { ANALYSER_CONFIG };

/**
 * Active audio capture source mode.
 * @typedef {"off" | "mic" | "tab"} AudioCaptureMode
 */

/**
 * Snapshot of the audio capture controller's current state.
 * @typedef {Object} AudioCaptureState
 * @property {AudioCaptureMode} mode - Active source mode (`"off"`, `"mic"`, or `"tab"`).
 * @property {boolean} active - `true` when an audio stream and `AnalyserNode` are live.
 * @property {string} deviceId - Selected audio input `deviceId` (empty string for default or tab capture).
 * @property {string} label - Human-readable label of the active audio track.
 * @property {string} status - User-facing status or error message.
 * @property {number} sampleRate - Sample rate in Hz of the active `AudioContext` (defaults to `48000`).
 * @property {number} fftSize - FFT window size of the active `AnalyserNode` (defaults to `1024`).
 */

/**
 * Result returned by `startMic` and `startTab`.
 * @typedef {{ ok: true, state: AudioCaptureState } | { ok: false, error: string }} AudioCaptureResult
 */

/**
 * Reusable per-frame sample buffers read from the live `AnalyserNode`.
 * @typedef {Object} AudioSamples
 * @property {Uint8Array} freqData - Live byte frequency spectrum (`fftSize / 2` bins).
 * @property {Uint8Array} timeData - Live byte time-domain waveform (`fftSize` samples).
 * @property {number} sampleRate - Sample rate of the active `AudioContext` in Hz.
 * @property {number} fftSize - FFT window size of the active `AnalyserNode`.
 */

/**
 * Configuration and dependency-injection options for {@link createAudioCaptureController}.
 * @typedef {Object} AudioCaptureOptions
 * @property {MediaDevices | null} [mediaDevices] - Optional `MediaDevices` implementation (defaults to `navigator.mediaDevices`).
 * @property {typeof AudioContext | null} [AudioContextClass] - Optional `AudioContext` constructor (defaults to browser `AudioContext`).
 * @property {(state: AudioCaptureState) => void} [onStateChange] - Callback invoked whenever capture state or status changes.
 * @property {(devices: MediaDeviceInfo[]) => void} [onDevicesChange] - Callback invoked with filtered `audioinput` devices.
 */

/**
 * Public API returned by {@link createAudioCaptureController}.
 * @typedef {Object} AudioCaptureController
 * @property {(deviceId?: string) => Promise<AudioCaptureResult>} startMic - Starts microphone or loopback input capture.
 * @property {() => Promise<AudioCaptureResult>} startTab - Starts browser tab or system audio capture via `getDisplayMedia`.
 * @property {(reasonStatus?: string) => Promise<void>} stop - Stops all media tracks, closes `AudioContext`, and resets mode to `"off"`.
 * @property {() => Promise<MediaDeviceInfo[]>} refreshDevices - Re-enumerates available `audioinput` devices.
 * @property {() => AudioSamples | null} readSamples - Populates and returns live FFT/waveform buffers, or `null` when inactive.
 * @property {() => AudioCaptureState} getState - Returns a snapshot of the current capture state.
 * @property {() => Promise<void>} destroy - Detaches `devicechange` listeners and stops any active capture.
 */

/**
 * Translates browser media capture exceptions into concise, user-facing messages.
 *
 * @param {unknown} err - Error thrown by `getUserMedia`, `getDisplayMedia`, or `AudioContext`.
 * @param {"mic" | "tab"} mode - Capture mode that was attempted.
 * @returns {string} Friendly error message suitable for UI display.
 */
function formatCaptureError(err, mode) {
  if (!err || typeof err !== "object") return "Audio capture failed.";
  const errorObj = /** @type {{ name?: string, message?: string }} */ (err);
  const name = errorObj.name || "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return mode === "tab"
      ? "Tab/system audio share was cancelled or blocked."
      : "Microphone permission denied or blocked.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No audio input device found.";
  }
  if (name === "NotReadableError" || name === "AbortError") {
    return "Selected audio device is busy or unavailable.";
  }
  return errorObj.message || "Audio capture failed.";
}

/**
 * Creates a controller that manages live device audio capture, Web Audio
 * `AnalyserNode` wiring, input device discovery, and clean resource teardown.
 *
 * @param {AudioCaptureOptions} [options={}] - Dependency overrides and lifecycle callbacks.
 * @returns {AudioCaptureController} Audio capture controller instance.
 */
export function createAudioCaptureController(options = {}) {
  const mediaDevices = options.mediaDevices ??
    (typeof navigator !== "undefined" ? navigator.mediaDevices : null);
  const AudioContextClass = options.AudioContextClass ??
    (typeof globalThis !== "undefined"
      ? globalThis.AudioContext ||
        /** @type {{ webkitAudioContext?: typeof AudioContext }} */ (globalThis).webkitAudioContext
      : null);
  const onStateChange = options.onStateChange ?? (() => {});
  const onDevicesChange = options.onDevicesChange ?? (() => {});

  /** @type {AudioCaptureMode} */
  let mode = "off";
  let activeDeviceId = "";
  let label = "";
  let status = "Audio Off (Synthetic)";
  /** @type {MediaStream | null} */
  let stream = null;
  /** @type {AudioContext | null} */
  let audioCtx = null;
  /** @type {AnalyserNode | null} */
  let analyser = null;
  /** @type {Uint8Array<ArrayBuffer> | null} */
  let freqData = null;
  /** @type {Uint8Array<ArrayBuffer> | null} */
  let timeData = null;
  /** @type {MediaDeviceInfo[]} */
  let devices = [];

  /**
   * Returns an immutable snapshot of the controller's current state.
   *
   * @returns {AudioCaptureState} Current capture state.
   */
  function getState() {
    return {
      mode,
      active: mode !== "off" && analyser !== null,
      deviceId: activeDeviceId,
      label,
      status,
      sampleRate: audioCtx ? audioCtx.sampleRate : 48000,
      fftSize: analyser ? analyser.fftSize : ANALYSER_CONFIG.fftSize,
    };
  }

  /** Notifies the `onStateChange` subscriber with the latest state snapshot. */
  function emitState() {
    onStateChange(getState());
  }

  /**
   * Enumerates available audio input devices (`kind === "audioinput"`) and
   * notifies `onDevicesChange`.
   *
   * @returns {Promise<MediaDeviceInfo[]>} Filtered list of audio input devices.
   */
  async function refreshDevices() {
    if (!mediaDevices || typeof mediaDevices.enumerateDevices !== "function") {
      return devices;
    }
    try {
      const all = await mediaDevices.enumerateDevices();
      devices = all.filter((d) => d.kind === "audioinput");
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
   * Stops any active capture stream, closes the `AudioContext`, clears sample
   * buffers, and transitions state back to `"off"`. Idempotent.
   *
   * @param {string} [reasonStatus="Audio Off (Synthetic)"] - Status label to report after stopping.
   * @returns {Promise<void>}
   */
  async function stop(reasonStatus = "Audio Off (Synthetic)") {
    const prevStream = stream;
    const prevCtx = audioCtx;

    stream = null;
    audioCtx = null;
    analyser = null;
    freqData = null;
    timeData = null;
    mode = "off";
    label = "";
    status = reasonStatus;

    if (prevStream) {
      for (const track of prevStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore already-stopped track errors
        }
      }
    }

    if (prevCtx && typeof prevCtx.close === "function" && prevCtx.state !== "closed") {
      try {
        await prevCtx.close();
      } catch {
        // Ignore close errors
      }
    }

    emitState();
  }

  /**
   * Connects an acquired `MediaStream` to a new `AudioContext` + `AnalyserNode`
   * and attaches an `ended` listener for automatic cleanup if the source ends.
   *
   * @param {MediaStream} nextStream - Active stream containing at least one audio track.
   * @param {"mic" | "tab"} nextMode - Source mode being activated.
   * @param {string} [deviceId=""] - Selected input `deviceId`, if applicable.
   * @returns {Promise<void>}
   */
  async function attachStream(nextStream, nextMode, deviceId = "") {
    if (!AudioContextClass) {
      for (const t of nextStream.getTracks()) t.stop();
      throw new Error("Web Audio API is not supported in this browser.");
    }

    /** @type {AudioContext | null} */
    let ctx = null;
    try {
      ctx = new AudioContextClass();
      if (ctx.state === "suspended" && typeof ctx.resume === "function") {
        await ctx.resume();
      }

      const source = ctx.createMediaStreamSource(nextStream);
      const node = ctx.createAnalyser();
      node.fftSize = ANALYSER_CONFIG.fftSize;
      node.smoothingTimeConstant = ANALYSER_CONFIG.smoothingTimeConstant;
      node.minDecibels = ANALYSER_CONFIG.minDecibels;
      node.maxDecibels = ANALYSER_CONFIG.maxDecibels;
      source.connect(node);

      const audioTrack = nextStream.getAudioTracks()[0];
      const trackLabel = audioTrack?.label ||
        (nextMode === "tab" ? "Tab / System Audio" : "Microphone");

      stream = nextStream;
      audioCtx = ctx;
      analyser = node;
      freqData = new Uint8Array(node.frequencyBinCount);
      timeData = new Uint8Array(node.fftSize);
      mode = nextMode;
      activeDeviceId = deviceId;
      label = trackLabel;
      status = nextMode === "tab" ? `Tab: ${trackLabel}` : `Input: ${trackLabel}`;

      if (audioTrack && typeof audioTrack.addEventListener === "function") {
        audioTrack.addEventListener("ended", () => {
          if (stream === nextStream) {
            stop("Audio source ended");
          }
        });
      }

      emitState();
    } catch (err) {
      for (const t of nextStream.getTracks()) {
        try {
          t.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      if (ctx && typeof ctx.close === "function" && ctx.state !== "closed") {
        try {
          await ctx.close();
        } catch {
          // Ignore close errors
        }
      }
      throw err;
    }
  }

  /**
   * Starts capturing audio from the user's microphone or a specific audio input
   * device (such as a USB interface or loopback driver) with voice processing
   * disabled (`echoCancellation`, `noiseSuppression`, `autoGainControl` off).
   *
   * @param {string} [deviceId=""] - Optional exact `MediaDeviceInfo.deviceId` to capture.
   * @returns {Promise<AudioCaptureResult>} Result indicating success or a user-facing error.
   */
  async function startMic(deviceId = "") {
    await stop();
    if (!mediaDevices || typeof mediaDevices.getUserMedia !== "function") {
      status = "Audio input not supported in this browser.";
      emitState();
      return { ok: false, error: status };
    }

    /** @type {MediaTrackConstraints} */
    const audioConstraints = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    };
    if (deviceId) {
      audioConstraints.deviceId = { exact: deviceId };
    }

    try {
      const nextStream = await mediaDevices.getUserMedia({ audio: audioConstraints });
      await attachStream(nextStream, "mic", deviceId);
      await refreshDevices();
      return { ok: true, state: getState() };
    } catch (err) {
      const msg = formatCaptureError(err, "mic");
      status = msg;
      emitState();
      return { ok: false, error: msg };
    }
  }

  /**
   * Starts capturing audio from a browser tab or system/device audio share via
   * `getDisplayMedia`, requesting `systemAudio: "include"` when supported (with
   * automatic fallback to `{ audio: true, video: true }`). Rejects and cleans
   * up if the user did not include an audio track in the shared source.
   *
   * @returns {Promise<AudioCaptureResult>} Result indicating success or a user-facing error.
   */
  async function startTab() {
    await stop();
    if (!mediaDevices || typeof mediaDevices.getDisplayMedia !== "function") {
      status = "Tab/system audio capture is not supported in this browser.";
      emitState();
      return { ok: false, error: status };
    }

    try {
      let nextStream;
      try {
        nextStream = await mediaDevices.getDisplayMedia(
          /** @type {DisplayMediaStreamOptions} */ ({
            audio: true,
            video: true,
            systemAudio: "include",
            selfBrowserSurface: "exclude",
            surfaceSwitching: "include",
          }),
        );
      } catch (constraintErr) {
        if (constraintErr instanceof TypeError) {
          nextStream = await mediaDevices.getDisplayMedia({ audio: true, video: true });
        } else {
          throw constraintErr;
        }
      }

      const audioTracks = nextStream.getAudioTracks();
      if (!audioTracks || audioTracks.length === 0) {
        for (const track of nextStream.getTracks()) track.stop();
        const msg = 'No audio track shared — enable "Share audio" in the picker.';
        status = msg;
        emitState();
        return { ok: false, error: msg };
      }

      await attachStream(nextStream, "tab", "");
      return { ok: true, state: getState() };
    } catch (err) {
      const msg = formatCaptureError(err, "tab");
      status = msg;
      emitState();
      return { ok: false, error: msg };
    }
  }

  /**
   * Reads the latest FFT frequency and time-domain waveform bytes into the
   * controller's pre-allocated buffers.
   *
   * @returns {AudioSamples | null} Live sample buffers, or `null` when capture is inactive.
   */
  function readSamples() {
    if (!analyser || !freqData || !timeData) {
      return null;
    }
    analyser.getByteFrequencyData(freqData);
    analyser.getByteTimeDomainData(timeData);
    return {
      freqData,
      timeData,
      sampleRate: audioCtx ? audioCtx.sampleRate : 48000,
      fftSize: analyser.fftSize,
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
    startMic,
    startTab,
    stop,
    refreshDevices,
    readSamples,
    getState,
    destroy,
  };
}
