/**
 * @fileoverview Outgoing Web Audio pipeline for personal call avatars.
 * Splits an input microphone stream into:
 * 1. An `AnalyserNode` branch providing live FFT & waveform samples for the shader.
 * 2. A configurable outgoing audio chain (`passthrough`, `studio`, or `mute`)
 *    routed into a `MediaStreamAudioDestinationNode` for WebRTC calls.
 * @module avatar-audio-pipeline
 */

import { ANALYSER_CONFIG } from "./audio-capture.js";
import { AVATAR_AUDIO_MODES } from "./avatar-settings.js";

/**
 * @typedef {"passthrough" | "studio" | "mute"} AvatarAudioMode
 */

/**
 * Configuration options for {@link createAvatarAudioPipeline}.
 * @typedef {Object} AvatarAudioPipelineOptions
 * @property {typeof AudioContext | null} [AudioContextClass] - Optional `AudioContext` constructor for dependency injection.
 * @property {AvatarAudioMode} [mode="passthrough"] - Initial outgoing mic processing mode.
 * @property {number} [fftSize=1024] - AnalyserNode FFT size (default `1024`).
 * @property {number} [smoothingTimeConstant=0.72] - AnalyserNode smoothing factor.
 * @property {boolean} [ownsInputTracks=true] - Whether `dispose()` stops tracks on `inputStream`.
 */

/**
 * Reusable sample buffers compatible with `AudioAnalyzer.update` and `packAudioTextureData`.
 * @typedef {Object} AvatarAudioSamples
 * @property {Uint8Array} freqData
 * @property {Uint8Array} timeData
 * @property {number} sampleRate
 * @property {number} fftSize
 */

/**
 * Public API returned by {@link createAvatarAudioPipeline}.
 * @typedef {Object} AvatarAudioPipeline
 * @property {(mode: AvatarAudioMode) => AvatarAudioMode} setMode
 * @property {() => AvatarAudioMode} getMode
 * @property {() => boolean} isMuted
 * @property {() => boolean} isDisposed
 * @property {() => AvatarAudioSamples | null} readSamples
 * @property {() => MediaStream} getOutputStream
 * @property {() => MediaStreamTrack | null} getOutputTrack
 * @property {() => Promise<void>} dispose
 */

/**
 * Sets an `AudioParam` smoothly via `setTargetAtTime` when available, or
 * directly assigns `.value` for minimal Web Audio test mocks.
 *
 * @param {AudioParam | { value: number, setTargetAtTime?: Function } | null | undefined} param
 * @param {number} value
 * @param {number} currentTime
 * @returns {void}
 */
function setParamSmooth(param, value, currentTime) {
  if (!param) return;
  if (typeof param.setTargetAtTime === "function") {
    param.setTargetAtTime(value, currentTime, 0.015);
  } else {
    param.value = value;
  }
}

/**
 * Creates a live Web Audio pipeline that analyzes microphone audio for shader
 * reactivity while producing a clean, studio-conditioned, or muted outgoing
 * audio track for WebRTC video calls.
 *
 * @param {MediaStream} inputStream - Live microphone `MediaStream`.
 * @param {AvatarAudioPipelineOptions} [options={}]
 * @returns {AvatarAudioPipeline}
 */
export function createAvatarAudioPipeline(inputStream, options = {}) {
  const Ctor = options.AudioContextClass ??
    globalThis.AudioContext ??
    /** @type {any} */ (globalThis).webkitAudioContext;

  if (!Ctor) {
    throw new Error("Web Audio API (AudioContext) is not supported in this browser.");
  }

  const ownsInputTracks = options.ownsInputTracks !== false;
  const fftSize = options.fftSize ?? ANALYSER_CONFIG.fftSize;
  const smoothingTimeConstant = options.smoothingTimeConstant ?? 0.72;

  /** @type {AvatarAudioMode} */
  let mode = AVATAR_AUDIO_MODES.includes(options.mode ?? "passthrough")
    ? /** @type {AvatarAudioMode} */ (options.mode ?? "passthrough")
    : "passthrough";

  let disposed = false;

  const audioCtx = new Ctor();

  function ensureContextRunning() {
    if (!disposed && audioCtx.state === "suspended" && typeof audioCtx.resume === "function") {
      Promise.resolve(audioCtx.resume()).catch(() => {});
    }
  }
  ensureContextRunning();

  const source = audioCtx.createMediaStreamSource(inputStream);
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = fftSize;
  analyser.smoothingTimeConstant = smoothingTimeConstant;
  analyser.minDecibels = ANALYSER_CONFIG.minDecibels;
  analyser.maxDecibels = ANALYSER_CONFIG.maxDecibels;

  const highpass = typeof audioCtx.createBiquadFilter === "function"
    ? audioCtx.createBiquadFilter()
    : null;
  if (highpass) {
    highpass.type = "highpass";
    highpass.frequency.value = 10;
  }

  const compressor = typeof audioCtx.createDynamicsCompressor === "function"
    ? audioCtx.createDynamicsCompressor()
    : null;

  const outGain = audioCtx.createGain();
  const destination = audioCtx.createMediaStreamDestination();

  // Analysis branch (always taps raw source for visual reactivity)
  source.connect(analyser);

  // Outgoing call audio branch
  /** @type {AudioNode} */
  let tail = source;
  if (highpass) {
    tail.connect(highpass);
    tail = highpass;
  }
  if (compressor) {
    tail.connect(compressor);
    tail = compressor;
  }
  tail.connect(outGain);
  outGain.connect(destination);

  const freqData = new Uint8Array(analyser.frequencyBinCount);
  const timeData = new Uint8Array(analyser.fftSize);

  /**
   * Applies Web Audio parameters for the given outgoing mode.
   *
   * @param {AvatarAudioMode} nextMode
   * @returns {AvatarAudioMode}
   */
  function applyMode(nextMode) {
    const safeMode = AVATAR_AUDIO_MODES.includes(nextMode) ? nextMode : "passthrough";
    mode = safeMode;
    const now = typeof audioCtx.currentTime === "number" ? audioCtx.currentTime : 0;

    if (safeMode === "studio") {
      if (highpass) setParamSmooth(highpass.frequency, 85, now);
      if (compressor) {
        setParamSmooth(compressor.threshold, -18, now);
        setParamSmooth(compressor.knee, 12, now);
        setParamSmooth(compressor.ratio, 3, now);
        setParamSmooth(compressor.attack, 0.005, now);
        setParamSmooth(compressor.release, 0.15, now);
      }
      setParamSmooth(outGain.gain, 1.05, now);
    } else if (safeMode === "mute") {
      setParamSmooth(outGain.gain, 0.0, now);
    } else {
      // Clean passthrough
      if (highpass) setParamSmooth(highpass.frequency, 10, now);
      if (compressor) {
        setParamSmooth(compressor.threshold, 0, now);
        setParamSmooth(compressor.knee, 0, now);
        setParamSmooth(compressor.ratio, 1, now);
      }
      setParamSmooth(outGain.gain, 1.0, now);
    }
    return mode;
  }

  applyMode(mode);

  /**
   * Updates the outgoing microphone processing mode.
   *
   * @param {AvatarAudioMode} nextMode
   * @returns {AvatarAudioMode}
   */
  function setMode(nextMode) {
    if (disposed) return mode;
    ensureContextRunning();
    return applyMode(nextMode);
  }

  /** @returns {AvatarAudioMode} */
  function getMode() {
    return mode;
  }

  /** @returns {boolean} */
  function isMuted() {
    return mode === "mute";
  }

  /** @returns {boolean} */
  function isDisposed() {
    return disposed;
  }

  /**
   * Reads live FFT & waveform samples for shader reactivity. When muted, zeros
   * the spectrum and centers the waveform at `128` so Voice Orb dims into
   * standby mode cleanly.
   *
   * @returns {AvatarAudioSamples | null}
   */
  function readSamples() {
    if (disposed) return null;
    ensureContextRunning();
    if (mode === "mute") {
      freqData.fill(0);
      timeData.fill(128);
    } else {
      analyser.getByteFrequencyData(freqData);
      analyser.getByteTimeDomainData(timeData);
    }
    return {
      freqData,
      timeData,
      sampleRate: audioCtx.sampleRate || 48000,
      fftSize: analyser.fftSize || fftSize,
    };
  }

  /** @returns {MediaStream} */
  function getOutputStream() {
    return destination.stream;
  }

  /** @returns {MediaStreamTrack | null} */
  function getOutputTrack() {
    const tracks = destination.stream.getAudioTracks();
    return tracks.length > 0 ? tracks[0] : null;
  }

  /** @returns {Promise<void>} */
  async function dispose() {
    if (disposed) return;
    disposed = true;

    for (const node of [source, analyser, highpass, compressor, outGain]) {
      if (node && typeof node.disconnect === "function") {
        try {
          node.disconnect();
        } catch {
          // Ignore already-disconnected nodes
        }
      }
    }

    if (ownsInputTracks && inputStream && typeof inputStream.getTracks === "function") {
      for (const track of inputStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
    }

    if (typeof audioCtx.close === "function") {
      try {
        await audioCtx.close();
      } catch {
        // Ignore close errors
      }
    }
  }

  return {
    setMode,
    getMode,
    isMuted,
    isDisposed,
    readSamples,
    getOutputStream,
    getOutputTrack,
    dispose,
  };
}
