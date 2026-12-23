import { ANALYSER_CONFIG } from "./audio-analysis.js";
import { AVATAR_AUDIO_MODES } from "./avatar-settings.js";

/**
 * @typedef {"passthrough" | "studio" | "mute"} AvatarAudioMode
 */

/**
 * Configuration options for {@link createAvatarAudioPipeline}.
 * @typedef {Object} AvatarAudioPipelineOptions
 * @property {typeof AudioContext | null} [AudioContextClass] - Optional `AudioContext` constructor for dependency injection.
 * @property {typeof MediaStream | null} [MediaStreamClass] - Optional `MediaStream` constructor for dependency injection.
 * @property {EventTarget | null} [eventTarget] - Target for user-gesture unlock listeners (`pointerdown` / `keydown`).
 * @property {AvatarAudioMode} [mode="passthrough"] - Initial outgoing mic processing mode.
 * @property {boolean} [bypassed=false] - Whether analysis and DSP conditioning start bypassed.
 * @property {number} [fftSize=1024] - AnalyserNode FFT size (default `1024`).
 * @property {number} [smoothingTimeConstant=0.76] - AnalyserNode smoothing factor.
 * @property {boolean} [ownsInputTracks=true] - Whether `dispose()` stops tracks on `inputStream`.
 * @property {((state: string) => void) | null} [onStateChange] - Optional `AudioContext` state callback.
 * @property {(() => void) | null} [onEnded] - Optional callback fired when the hardware input track ends.
 * @property {(() => void) | null} [onDispose] - Optional callback fired once when the pipeline disposes.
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
 * @property {(bypass: boolean) => boolean} setBypass
 * @property {() => boolean} isBypassed
 * @property {() => boolean} isMuted
 * @property {() => boolean} isDisposed
 * @property {() => string} getContextState
 * @property {() => AvatarAudioSamples | null} readSamples
 * @property {() => MediaStream} getOutputStream
 * @property {() => MediaStreamTrack | null} getOutputTrack
 * @property {MediaStream} outputStream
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
 * Wraps tracks in a `MediaStream` using `StreamCtor` or a lightweight mock.
 * @param {typeof MediaStream | null | undefined} StreamCtor
 * @param {MediaStreamTrack[]} tracks
 * @returns {MediaStream}
 */
function wrapStream(StreamCtor, tracks) {
  if (StreamCtor) {
    return new StreamCtor(tracks);
  }
  return /** @type {MediaStream} */ (/** @type {unknown} */ ({
    getTracks: () => [...tracks],
    getAudioTracks: () => tracks.filter((t) => t.kind === "audio"),
    getVideoTracks: () => tracks.filter((t) => t.kind === "video"),
  }));
}

/**
 * Creates a live Web Audio pipeline that analyzes microphone audio for shader
 * reactivity while producing a clean AEC-safe, studio-conditioned, or muted
 * outgoing audio track for WebRTC video calls.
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

  const StreamCtor = options.MediaStreamClass ??
    (typeof MediaStream !== "undefined" ? MediaStream : null);
  const eventTarget = options.eventTarget !== undefined
    ? options.eventTarget
    : (typeof window !== "undefined"
      ? window
      : (typeof document !== "undefined" ? document : null));

  const ownsInputTracks = options.ownsInputTracks !== false;
  const fftSize = options.fftSize ?? ANALYSER_CONFIG.fftSize;
  const smoothingTimeConstant = options.smoothingTimeConstant ??
    ANALYSER_CONFIG.smoothingTimeConstant;

  /** @type {AvatarAudioMode} */
  let mode = AVATAR_AUDIO_MODES.includes(options.mode ?? "passthrough")
    ? /** @type {AvatarAudioMode} */ (options.mode ?? "passthrough")
    : "passthrough";

  let bypassed = Boolean(options.bypassed);
  let mutedByExtension = false;
  let disposed = false;
  let gestureListenersAttached = false;

  const inputTracks = typeof inputStream?.getAudioTracks === "function"
    ? inputStream.getAudioTracks()
    : (typeof inputStream?.getTracks === "function" ? inputStream.getTracks() : []);
  /** @type {any} */
  const inputTrack = inputTracks.length > 0 ? inputTracks[0] : null;
  const usesNativeOutTrack = mode !== "studio" && Boolean(inputTrack);

  /** @type {any} */
  let clonedAnalysisTrack = null;
  /** @type {any} */
  let audioCtx = null;
  /** @type {any} */
  let source = null;
  /** @type {any} */
  let analyser = null;
  /** @type {any} */
  let silentSink = null;
  /** @type {Uint8Array | null} */
  let freqData = null;
  /** @type {Uint8Array | null} */
  let timeData = null;

  const handleUserGesture = () => {
    ensureContextRunning();
  };

  function attachGestureUnlock() {
    if (
      disposed ||
      gestureListenersAttached ||
      !eventTarget ||
      typeof eventTarget.addEventListener !== "function"
    ) {
      return;
    }
    gestureListenersAttached = true;
    eventTarget.addEventListener("pointerdown", handleUserGesture, { passive: true });
    eventTarget.addEventListener("keydown", handleUserGesture, { passive: true });
  }

  function detachGestureUnlock() {
    if (
      !gestureListenersAttached ||
      !eventTarget ||
      typeof eventTarget.removeEventListener !== "function"
    ) {
      return;
    }
    gestureListenersAttached = false;
    eventTarget.removeEventListener("pointerdown", handleUserGesture);
    eventTarget.removeEventListener("keydown", handleUserGesture);
  }

  function needsContextUnlock() {
    return Boolean(
      audioCtx && (audioCtx.state === "suspended" || audioCtx.state === "interrupted"),
    );
  }

  function ensureContextRunning() {
    if (disposed || !audioCtx) return;
    if (needsContextUnlock()) {
      attachGestureUnlock();
      if (typeof audioCtx.resume === "function") {
        Promise.resolve(audioCtx.resume())
          .then(() => {
            if (!disposed && audioCtx && audioCtx.state === "running") {
              detachGestureUnlock();
            }
            if (audioCtx) {
              options.onStateChange?.(audioCtx.state);
            }
          })
          .catch(() => {});
      }
    } else if (audioCtx.state === "running") {
      detachGestureUnlock();
    }
  }

  const handleCtxStateChange = () => {
    if (disposed || !audioCtx) return;
    if (audioCtx.state === "running") {
      detachGestureUnlock();
    } else if (needsContextUnlock()) {
      attachGestureUnlock();
    }
    options.onStateChange?.(audioCtx.state);
  };

  function ensureAudioGraph() {
    if (audioCtx || disposed) return;

    let analysisInputStream = inputStream;
    if (usesNativeOutTrack && inputTrack && typeof inputTrack.clone === "function") {
      try {
        clonedAnalysisTrack = inputTrack.clone();
        analysisInputStream = wrapStream(StreamCtor, [clonedAnalysisTrack]);
      } catch {
        clonedAnalysisTrack = null;
        analysisInputStream = inputStream;
      }
    }

    audioCtx = new Ctor();
    if (typeof audioCtx.addEventListener === "function") {
      audioCtx.addEventListener("statechange", handleCtxStateChange);
    }
    ensureContextRunning();

    source = audioCtx.createMediaStreamSource(analysisInputStream);
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = fftSize;
    analyser.smoothingTimeConstant = smoothingTimeConstant;
    analyser.minDecibels = ANALYSER_CONFIG.minDecibels;
    analyser.maxDecibels = ANALYSER_CONFIG.maxDecibels;

    // Connect analysis branch (plus a zero-gain sink so WebKit pulls the graph
    // without echoing microphone audio to speakers).
    source.connect(analyser);
    if (audioCtx.destination && typeof audioCtx.createGain === "function") {
      silentSink = audioCtx.createGain();
      if (silentSink.gain) silentSink.gain.value = 0;
      analyser.connect(silentSink);
      silentSink.connect(audioCtx.destination);
    }

    freqData = new Uint8Array(analyser.frequencyBinCount);
    timeData = new Uint8Array(analyser.fftSize);
  }

  /** @type {any} */
  let highpass = null;
  /** @type {any} */
  let compressor = null;
  /** @type {any} */
  let outGain = null;
  /** @type {any} */
  let destination = null;
  /** @type {MediaStream} */
  let outgoingStream;

  if (usesNativeOutTrack) {
    outgoingStream = wrapStream(StreamCtor, [inputTrack]);
    if (!bypassed) {
      ensureAudioGraph();
    }
  } else {
    ensureAudioGraph();
    highpass = typeof audioCtx.createBiquadFilter === "function"
      ? audioCtx.createBiquadFilter()
      : null;
    if (highpass) {
      highpass.type = "highpass";
      highpass.frequency.value = 10;
    }

    compressor = typeof audioCtx.createDynamicsCompressor === "function"
      ? audioCtx.createDynamicsCompressor()
      : null;

    outGain = audioCtx.createGain();
    destination = audioCtx.createMediaStreamDestination();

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
    outgoingStream = destination.stream;
  }

  /** @type {Set<any>} */
  const liveOutputTracks = new Set();

  /**
   * Registers ref-counted `stop()` and `clone()` tracking on an outgoing track
   * so `const c = track.clone(); track.stop();` keeps the pipeline alive until
   * all clones stop.
   *
   * @param {any} track
   */
  function manageOutputTrack(track) {
    if (!track || liveOutputTracks.has(track)) return;
    liveOutputTracks.add(track);

    const origStop = typeof track.stop === "function" ? track.stop.bind(track) : null;
    const origClone = typeof track.clone === "function" ? track.clone.bind(track) : null;

    if (origClone) {
      track.clone = () => {
        const cloned = origClone();
        manageOutputTrack(cloned);
        return cloned;
      };
    }

    const onTrackEnded = () => {
      liveOutputTracks.delete(track);
      if (liveOutputTracks.size === 0) {
        void dispose();
      }
    };

    if (typeof track.addEventListener === "function") {
      track.addEventListener("ended", onTrackEnded);
    }

    if (origStop) {
      track.stop = () => {
        liveOutputTracks.delete(track);
        const remaining = liveOutputTracks.size;
        // If this is the shared native input track and live clones still exist,
        // defer stopping the underlying hardware track until the last clone stops.
        if (track !== inputTrack || remaining === 0) {
          try {
            origStop();
          } catch {
            // Ignore already-stopped track errors
          }
        }
        if (remaining === 0) {
          void dispose();
        }
      };
    }
  }

  const handleInputEnded = () => {
    if (disposed) return;
    options.onEnded?.();
    void dispose();
  };

  if (inputTrack && typeof inputTrack.addEventListener === "function") {
    inputTrack.addEventListener("ended", handleInputEnded);
  }

  const initialOutTrack = typeof outgoingStream?.getAudioTracks === "function"
    ? (outgoingStream.getAudioTracks()[0] ?? null)
    : null;
  if (initialOutTrack) {
    manageOutputTrack(initialOutTrack);
  }

  /**
   * Applies Web Audio parameters or track mute state for the given outgoing mode.
   *
   * @param {AvatarAudioMode} nextMode
   * @returns {AvatarAudioMode}
   */
  function applyMode(nextMode) {
    const safeMode = AVATAR_AUDIO_MODES.includes(nextMode) ? nextMode : "passthrough";
    mode = safeMode;
    const now = audioCtx && typeof audioCtx.currentTime === "number" ? audioCtx.currentTime : 0;

    if (usesNativeOutTrack) {
      if (bypassed || safeMode !== "mute") {
        // Only unmute if this pipeline itself muted the track; preserve call-app mutes.
        if (mutedByExtension) {
          mutedByExtension = false;
          if (inputTrack) inputTrack.enabled = true;
          for (const t of liveOutputTracks) t.enabled = true;
        }
      } else {
        const anyLiveEnabled = (inputTrack && inputTrack.enabled !== false) ||
          [...liveOutputTracks].some((t) => t.enabled !== false);
        if (anyLiveEnabled) {
          mutedByExtension = true;
          if (inputTrack) inputTrack.enabled = false;
          for (const t of liveOutputTracks) t.enabled = false;
        }
      }
      return mode;
    }

    if (bypassed) {
      if (highpass) setParamSmooth(highpass.frequency, 10, now);
      if (compressor) {
        setParamSmooth(compressor.threshold, 0, now);
        setParamSmooth(compressor.knee, 0, now);
        setParamSmooth(compressor.ratio, 1, now);
      }
      if (outGain) setParamSmooth(outGain.gain, 1.0, now);
      return mode;
    }

    if (safeMode === "studio") {
      if (highpass) setParamSmooth(highpass.frequency, 85, now);
      if (compressor) {
        setParamSmooth(compressor.threshold, -18, now);
        setParamSmooth(compressor.knee, 12, now);
        setParamSmooth(compressor.ratio, 3, now);
        setParamSmooth(compressor.attack, 0.005, now);
        setParamSmooth(compressor.release, 0.15, now);
      }
      if (outGain) setParamSmooth(outGain.gain, 1.05, now);
    } else if (safeMode === "mute") {
      if (outGain) setParamSmooth(outGain.gain, 0.0, now);
    } else {
      if (highpass) setParamSmooth(highpass.frequency, 10, now);
      if (compressor) {
        setParamSmooth(compressor.threshold, 0, now);
        setParamSmooth(compressor.knee, 0, now);
        setParamSmooth(compressor.ratio, 1, now);
      }
      if (outGain) setParamSmooth(outGain.gain, 1.0, now);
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
    if (!bypassed) {
      ensureContextRunning();
    }
    return applyMode(nextMode);
  }

  /**
   * Toggles non-destructive bypass of audio analysis and outgoing conditioning.
   *
   * @param {boolean} nextBypass
   * @returns {boolean}
   */
  function setBypass(nextBypass) {
    if (disposed) return bypassed;
    const next = Boolean(nextBypass);
    if (next === bypassed) return bypassed;
    bypassed = next;
    if (!bypassed) {
      ensureAudioGraph();
      ensureContextRunning();
    }
    applyMode(mode);
    return bypassed;
  }

  /** @returns {boolean} */
  function isBypassed() {
    return bypassed;
  }

  /** @returns {AvatarAudioMode} */
  function getMode() {
    return mode;
  }

  /** @returns {boolean} */
  function isMuted() {
    return !bypassed && mode === "mute";
  }

  /** @returns {boolean} */
  function isDisposed() {
    return disposed;
  }

  /** @returns {string} */
  function getContextState() {
    return audioCtx ? String(audioCtx.state ?? "unknown") : "none";
  }

  /**
   * Returns true if the call application disabled all active outgoing tracks
   * (e.g., Meet/Zoom UI mute button) while pipeline mode is not `"mute"`.
   * @returns {boolean}
   */
  function isExternallyMuted() {
    if (mode === "mute") return false;
    if (liveOutputTracks.size === 0) {
      return initialOutTrack ? initialOutTrack.enabled === false : false;
    }
    for (const t of liveOutputTracks) {
      if (t.enabled !== false) return false;
    }
    return true;
  }

  /**
   * Reads live FFT & waveform samples for shader reactivity. Returns `null`
   * whenever the `AudioContext` is not `"running"`, the input track has ended or
   * muted, or the call app muted the outgoing track (`enabled === false`).
   * When pipeline `mode === "mute"` on a running context, returns zeroed standby
   * buffers so Voice Orb dims smoothly.
   *
   * @returns {AvatarAudioSamples | null}
   */
  function readSamples() {
    if (disposed || bypassed || !audioCtx || !analyser || !freqData || !timeData) return null;
    if (audioCtx.state !== "running") {
      return null;
    }
    if (inputTrack && (inputTrack.readyState === "ended" || inputTrack.muted === true)) {
      return null;
    }
    if (isExternallyMuted()) {
      return null;
    }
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
    return outgoingStream;
  }

  /** @returns {MediaStreamTrack | null} */
  function getOutputTrack() {
    const tracks = outgoingStream?.getAudioTracks?.() ?? [];
    return tracks.length > 0 ? tracks[0] : null;
  }

  /** @returns {Promise<void>} */
  async function dispose() {
    if (disposed) return;
    disposed = true;
    detachGestureUnlock();

    if (audioCtx && typeof audioCtx.removeEventListener === "function") {
      audioCtx.removeEventListener("statechange", handleCtxStateChange);
    }
    if (inputTrack && typeof inputTrack.removeEventListener === "function") {
      inputTrack.removeEventListener("ended", handleInputEnded);
    }

    for (const node of [source, analyser, silentSink, highpass, compressor, outGain]) {
      if (node && typeof node.disconnect === "function") {
        try {
          node.disconnect();
        } catch {
          // Ignore already-disconnected nodes
        }
      }
    }

    if (clonedAnalysisTrack && typeof clonedAnalysisTrack.stop === "function") {
      try {
        clonedAnalysisTrack.stop();
      } catch {
        // Ignore cloned analysis track stop errors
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

    if (audioCtx && typeof audioCtx.close === "function" && audioCtx.state !== "closed") {
      try {
        await audioCtx.close();
      } catch {
        // Ignore close errors
      }
    }

    options.onDispose?.();
  }

  return {
    setMode,
    getMode,
    setBypass,
    isBypassed,
    isMuted,
    isDisposed,
    getContextState,
    readSamples,
    getOutputStream,
    getOutputTrack,
    get outputStream() {
      return outgoingStream;
    },
    dispose,
  };
}
