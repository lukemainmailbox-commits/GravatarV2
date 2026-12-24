// GENERATED FILE — DO NOT EDIT DIRECTLY.
// Built by scripts/build-extension.js from src/ modules.
(() => {
  "use strict";
  // --- src/audio-analysis.js ---
  const __mod_src_audio_analysis_js = (() => {
/**
 * @fileoverview Pure digital signal processing (DSP) helpers for live Web Audio
 * frequency/time-domain analysis, envelope smoothing, onset detection, and
 * WebGL2 audio texture packing.
 * @module audio-analysis
 */

/**
 * Inclusive-low, exclusive-high frequency range in Hz for the bass band.
 * @type {readonly [number, number]}
 */
const BASS_RANGE = [20, 160];

/**
 * Inclusive-low, exclusive-high frequency range in Hz for the mid band.
 * @type {readonly [number, number]}
 */
const MID_RANGE = [160, 1400];

/**
 * Inclusive-low, exclusive-high frequency range in Hz for the high band.
 * @type {readonly [number, number]}
 */
const HIGH_RANGE = [1400, 8000];

/**
 * Width (in texels) of the 2-row WebGL2 audio data texture (`512 x 2`).
 * Row 0 stores the FFT spectrum; row 1 stores the time-domain waveform.
 * @type {number}
 */
const AUDIO_TEX_WIDTH = 512;

/**
 * Default Web Audio `AnalyserNode` configuration tuned for music reactivity.
 * @type {Readonly<{ fftSize: number, smoothingTimeConstant: number, minDecibels: number, maxDecibels: number }>}
 */
const ANALYSER_CONFIG = Object.freeze({
  fftSize: 1024,
  smoothingTimeConstant: 0.76,
  minDecibels: -85,
  maxDecibels: -15,
});

/** Exponential attack rate (1/s) for rising audio band envelopes. */
const ATTACK_RATE = 48.0;

/** Exponential release rate (1/s) for decaying audio band envelopes. */
const RELEASE_RATE = 9.0;

/** Adaptation rate (1/s) for the rolling bass baseline used in onset detection. */
const BASELINE_RATE = 3.5;

/** Exponential decay rate (1/s) for the transient beat impulse. */
const PULSE_DECAY_RATE = 8.5;

/**
 * Instantaneous gain-scaled frequency band energies and time-domain RMS.
 * @typedef {Object} BandEnergies
 * @property {number} bass - Normalized bass energy in `[0, 1]` (20–160 Hz).
 * @property {number} mid - Normalized mid-range energy in `[0, 1]` (160–1,400 Hz).
 * @property {number} high - Normalized high-frequency energy in `[0, 1]` (1.4–8 kHz).
 * @property {number} rms - Normalized root-mean-square loudness in `[0, 1]`.
 */

/**
 * Smoothed per-frame audio features including adaptive onset detection.
 * @typedef {BandEnergies & { beatPulse: number }} AudioFeatures
 */

/**
 * Stateful audio feature analyzer that tracks smoothed envelopes and bass onsets.
 * @typedef {Object} AudioAnalyzer
 * @property {(freqData: Uint8Array, timeData: Uint8Array, sampleRate: number, fftSize: number, gain: number, dt: number) => AudioFeatures} update
 *   Advances envelopes and onset detection for the current frame.
 * @property {() => void} reset
 *   Resets all smoothed envelopes, rolling baseline, and beat pulse to zero.
 */

/**
 * Clamps a numeric value to `[0, 1]`, mapping non-finite values to `0`.
 *
 * @param {number} v - Input number to clamp.
 * @returns {number} Value constrained to `[0, 1]`.
 */
function clamp01(v) {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Converts a frequency in Hertz to the nearest FFT bin index, clamped to
 * `[0, fftSize / 2 - 1]`.
 *
 * @param {number} hz - Target frequency in Hz.
 * @param {number} sampleRate - AudioContext sample rate in Hz (e.g. `48000`).
 * @param {number} fftSize - AnalyserNode FFT window size (e.g. `1024`).
 * @returns {number} Clamped zero-based FFT bin index.
 */
function hzToBin(hz, sampleRate, fftSize) {
  const maxBin = Math.max(0, Math.floor(fftSize / 2) - 1);
  if (!Number.isFinite(hz) || hz <= 0 || sampleRate <= 0 || fftSize <= 0) {
    return 0;
  }
  const bin = Math.round((hz * fftSize) / sampleRate);
  return Math.max(0, Math.min(maxBin, bin));
}

/**
 * Computes the normalized mean magnitude across a half-open range of FFT bins.
 *
 * @param {Uint8Array} freqData - Byte frequency data (`0..255` per bin).
 * @param {number} startBin - Inclusive starting bin index.
 * @param {number} endBinExclusive - Exclusive ending bin index.
 * @returns {number} Mean normalized energy in `[0, 1]`.
 */
function bandEnergy(freqData, startBin, endBinExclusive) {
  const maxLen = freqData.length;
  const lo = Math.max(0, Math.min(maxLen - 1, startBin));
  const hi = Math.max(lo + 1, Math.min(maxLen, endBinExclusive));
  let sum = 0;
  for (let i = lo; i < hi; i++) {
    sum += freqData[i];
  }
  return sum / ((hi - lo) * 255);
}

/**
 * Extracts Hz-accurate bass, mid, and high frequency band energies along with
 * time-domain RMS loudness, scaled by `gain` and clamped to `[0, 1]`.
 *
 * Contiguous bands use non-overlapping half-open bin intervals starting at
 * bin `>= 1` so DC offset (bin 0) is excluded and adjacent bands never overlap.
 *
 * @param {Uint8Array} freqData - Byte frequency spectrum from `AnalyserNode.getByteFrequencyData`.
 * @param {Uint8Array | null | undefined} timeData - Byte waveform from `AnalyserNode.getByteTimeDomainData` (centered at `128`).
 * @param {number} sampleRate - AudioContext sample rate in Hz.
 * @param {number} fftSize - AnalyserNode FFT window size.
 * @param {number} [gain=1.0] - Linear input sensitivity multiplier.
 * @returns {BandEnergies} Gain-scaled, clamped band energies and RMS loudness.
 */
function computeBands(freqData, timeData, sampleRate, fftSize, gain = 1.0) {
  const safeGain = Number.isFinite(gain) && gain > 0 ? gain : 0;

  const bassStart = Math.max(1, hzToBin(BASS_RANGE[0], sampleRate, fftSize));
  const bassEnd = Math.max(bassStart + 1, hzToBin(BASS_RANGE[1], sampleRate, fftSize));

  const midStart = bassEnd;
  const midEnd = Math.max(midStart + 1, hzToBin(MID_RANGE[1], sampleRate, fftSize));

  const highStart = midEnd;
  const highEnd = Math.max(highStart + 1, hzToBin(HIGH_RANGE[1], sampleRate, fftSize));

  const bass = clamp01(bandEnergy(freqData, bassStart, bassEnd) * safeGain);
  const mid = clamp01(bandEnergy(freqData, midStart, midEnd) * safeGain);
  const high = clamp01(bandEnergy(freqData, highStart, highEnd) * safeGain);

  let sqSum = 0;
  const n = timeData ? timeData.length : 0;
  for (let i = 0; i < n; i++) {
    const centered = (timeData[i] - 128) / 128;
    sqSum += centered * centered;
  }
  const rawRms = n > 0 ? Math.sqrt(sqSum / n) : 0;
  const rms = clamp01(rawRms * safeGain);

  return { bass, mid, high, rms };
}

/**
 * Applies an asymmetric exponential attack/release filter to a band value.
 *
 * @param {number} current - Previous smoothed value in `[0, 1]`.
 * @param {number} target - Instantaneous target value in `[0, 1]`.
 * @param {number} dt - Elapsed frame delta time in seconds (`> 0`).
 * @returns {number} Updated smoothed value in `[0, 1]`.
 */
function smoothEnvelope(current, target, dt) {
  const rate = target > current ? ATTACK_RATE : RELEASE_RATE;
  const alpha = 1.0 - Math.exp(-rate * dt);
  return clamp01(current + (target - current) * alpha);
}

/**
 * Creates a stateful audio analyzer that maintains fast-attack/smooth-release
 * envelopes for each band and detects percussive bass onsets (`beatPulse`)
 * against an adaptive rolling bass average.
 *
 * @returns {AudioAnalyzer} Analyzer instance with `update` and `reset` methods.
 */
function createAudioAnalyzer() {
  const state = {
    bass: 0,
    mid: 0,
    high: 0,
    rms: 0,
    beatPulse: 0,
    bassAvg: 0,
    initialized: false,
  };

  /** Resets all internal envelopes, baseline history, and beat pulse to zero. */
  function reset() {
    state.bass = 0;
    state.mid = 0;
    state.high = 0;
    state.rms = 0;
    state.beatPulse = 0;
    state.bassAvg = 0;
    state.initialized = false;
  }

  /**
   * Processes one frame of FFT and time-domain samples and returns smoothed
   * band energies plus a transient onset pulse.
   *
   * @param {Uint8Array} freqData - Byte frequency spectrum (`0..255`).
   * @param {Uint8Array} timeData - Byte time-domain waveform (`0..255`, centered at `128`).
   * @param {number} sampleRate - AudioContext sample rate in Hz.
   * @param {number} fftSize - AnalyserNode FFT size.
   * @param {number} gain - Linear input gain multiplier.
   * @param {number} dt - Frame delta time in seconds (clamped to `[0, 0.1]`).
   * @returns {AudioFeatures} Smoothed bands, RMS, and transient `beatPulse` in `[0, 1]`.
   */
  function update(freqData, timeData, sampleRate, fftSize, gain, dt) {
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    const raw = computeBands(freqData, timeData, sampleRate, fftSize, gain);

    if (safeDt > 0) {
      state.bass = smoothEnvelope(state.bass, raw.bass, safeDt);
      state.mid = smoothEnvelope(state.mid, raw.mid, safeDt);
      state.high = smoothEnvelope(state.high, raw.high, safeDt);
      state.rms = smoothEnvelope(state.rms, raw.rms, safeDt);

      // Decay previous pulse first
      state.beatPulse = clamp01(state.beatPulse * Math.exp(-PULSE_DECAY_RATE * safeDt));

      if (!state.initialized) {
        state.bassAvg = raw.bass;
        state.initialized = true;
      } else {
        const threshold = Math.max(0.08, state.bassAvg * 1.28);
        const excess = raw.bass - threshold;
        if (excess > 0) {
          const onset = clamp01(excess * 3.2);
          if (onset > state.beatPulse) {
            state.beatPulse = onset;
          }
        }
        const avgAlpha = 1.0 - Math.exp(-BASELINE_RATE * safeDt);
        state.bassAvg += (raw.bass - state.bassAvg) * avgAlpha;
      }
    }

    return {
      bass: state.bass,
      mid: state.mid,
      high: state.high,
      rms: state.rms,
      beatPulse: state.beatPulse,
    };
  }

  return { update, reset };
}

/**
 * Packs FFT spectrum data (row 0) and time-domain waveform data (row 1) into a
 * contiguous `AUDIO_TEX_WIDTH * 2` byte buffer suitable for WebGL2 `R8` texture
 * upload. Pass a pre-allocated `target` buffer to avoid per-frame allocations.
 *
 * When `active` is `false` (or sample arrays are missing), row 0 is zeroed and
 * row 1 is filled with `128` (silent waveform midpoint).
 *
 * @param {Uint8Array | null | undefined} freqData - Byte FFT frequency data.
 * @param {Uint8Array | null | undefined} timeData - Byte time-domain waveform data.
 * @param {number} [gain=1.0] - Linear gain applied to FFT spectrum bytes (clamped to `0..255`).
 * @param {boolean} [active=true] - Whether live audio sampling is currently active.
 * @param {Uint8Array | null} [target=null] - Optional reusable buffer of length `>= AUDIO_TEX_WIDTH * 2`.
 * @returns {Uint8Array} The populated `1024`-byte texture buffer (`target` if provided).
 */
function packAudioTextureData(freqData, timeData, gain = 1.0, active = true, target = null) {
  const out = target && target.length >= AUDIO_TEX_WIDTH * 2
    ? target
    : new Uint8Array(AUDIO_TEX_WIDTH * 2);

  if (!active || !freqData || !timeData) {
    out.fill(0, 0, AUDIO_TEX_WIDTH);
    out.fill(128, AUDIO_TEX_WIDTH, AUDIO_TEX_WIDTH * 2);
    return out;
  }

  const safeGain = Number.isFinite(gain) && gain > 0 ? gain : 0;
  const fLen = freqData.length;
  const tLen = timeData.length;

  for (let i = 0; i < AUDIO_TEX_WIDTH; i++) {
    const fIdx = fLen === AUDIO_TEX_WIDTH ? i : Math.floor((i * fLen) / AUDIO_TEX_WIDTH);
    const scaled = Math.round(freqData[fIdx] * safeGain);
    out[i] = scaled < 0 ? 0 : scaled > 255 ? 255 : scaled;

    const tIdx = tLen === AUDIO_TEX_WIDTH ? i : Math.floor((i * tLen) / AUDIO_TEX_WIDTH);
    out[AUDIO_TEX_WIDTH + i] = timeData[tIdx];
  }

  return out;
}

  return { BASS_RANGE, MID_RANGE, HIGH_RANGE, AUDIO_TEX_WIDTH, ANALYSER_CONFIG, clamp01, hzToBin, computeBands, createAudioAnalyzer, packAudioTextureData };
  })();
  // --- src/audio-gpu.js ---
  const __mod_src_audio_gpu_js = (() => {
/**
 * @fileoverview WebGL2 audio texture management (`512 x 2` `R8` spectrum +
 * waveform texture) and unified per-frame shader uniform computation for both
 * live-audio and synthetic-BPM modes.
 * @module audio-gpu
 */

const { AUDIO_TEX_WIDTH, clamp01 } = __mod_src_audio_analysis_js;

/**
 * Input parameters for computing per-frame shader audio uniforms.
 * @typedef {Object} FrameAudioUniformParams
 * @property {"mandelbulb" | "techno" | "horizon" | "singularity" | "voice" | string} activeShader - Currently active shader tab identifier.
 * @property {boolean} audioActive - `true` when live device audio is actively sampling.
 * @property {boolean} [shaderAudioEnabled=true] - Per-shader opt-in toggle allowing each shader to independently enable or disable live audio reactivity.
 * @property {{ bass?: number, mid?: number, high?: number, rms?: number, beatPulse?: number } | null | undefined} liveAudio
 *   Latest smoothed audio features from `AudioAnalyzer.update`, or `null` when inactive.
 * @property {number} beatCount - Continuous beat counter used for synthetic BPM envelopes.
 * @property {number} [bpm=132] - Beats per minute used in synthetic fallback mode.
 * @property {number} [audioReact=1.0] - User-controlled reactivity multiplier (`0.0–2.0`).
 * @property {number} [dt=0.016] - Frame delta time in seconds.
 */

/**
 * Per-frame audio uniform values bound to both WebGL2 fragment shaders.
 * @typedef {Object} FrameAudioUniforms
 * @property {[number, number, number, number]} audio - `u_audio` vec4 `[bass, mid, high, rms]`.
 * @property {number} beatPulse - `u_beatPulse` transient kick/onset impulse in `[0, 1]`.
 * @property {number} audioActive - `u_audioActive` flag (`1.0` when live audio is on, `0.0` otherwise).
 * @property {number} audioReact - `u_audioReact` non-negative reactivity scale.
 * @property {number} beatDelta - Increment to add to the continuous `beatCount` for this frame.
 */

/**
 * Allocates and initializes a `width x 2` WebGL2 `R8` texture bound to
 * `TEXTURE0` for streaming FFT spectrum (row 0) and waveform (row 1) data to
 * fragment shaders.
 *
 * Uses `CLAMP_TO_EDGE` wrapping, `LINEAR` filtering, and `UNPACK_ALIGNMENT = 1`.
 * Initial texels are filled with `0` on row 0 and `128` on row 1 (silence).
 *
 * @param {WebGL2RenderingContext} gl - Active WebGL2 rendering context.
 * @param {number} [width=AUDIO_TEX_WIDTH] - Texture width in texels (default `512`).
 * @returns {WebGLTexture | null} The allocated WebGL2 texture object.
 */
function initAudioTexture(gl, width = AUDIO_TEX_WIDTH) {
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  const initial = new Uint8Array(width * 2);
  initial.fill(0, 0, width);
  initial.fill(128, width, width * 2);

  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.R8,
    width,
    2,
    0,
    gl.RED,
    gl.UNSIGNED_BYTE,
    initial,
  );

  return tex;
}

/**
 * Uploads packed FFT + waveform bytes into an existing `width x 2` `R8` audio
 * texture on `TEXTURE0` in-place via `texSubImage2D` (without reallocating GPU
 * storage).
 *
 * @param {WebGL2RenderingContext} gl - Active WebGL2 rendering context.
 * @param {WebGLTexture | null} tex - Audio texture created by {@link initAudioTexture}.
 * @param {Uint8Array} buffer - Packed `width * 2` byte buffer from `packAudioTextureData`.
 * @param {number} [width=AUDIO_TEX_WIDTH] - Texture width in texels (default `512`).
 * @returns {void}
 */
function uploadAudioTexture(gl, tex, buffer, width = AUDIO_TEX_WIDTH) {
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texSubImage2D(
    gl.TEXTURE_2D,
    0,
    0,
    0,
    width,
    2,
    gl.RED,
    gl.UNSIGNED_BYTE,
    buffer,
  );
}

/**
 * Computes the unified per-frame shader audio uniforms and beat progression
 * delta.
 *
 * - When `audioActive` is `true`, both shaders receive pure live audio bands
 *   and onset pulses with zero synthetic beat bleed, and `beatDelta` advances
 *   dynamically with live energy and kick transients.
 * - When `audioActive` is `false`, `mandelbulb` receives zeroed uniforms
 *   (preserving baseline rendering) while `techno` falls back to synthetic
 *   4-on-the-floor BPM envelopes.
 *
 * @param {FrameAudioUniformParams} params - Frame timing, shader mode, and live audio inputs.
 * @returns {FrameAudioUniforms} Computed uniform values and `beatDelta` for this frame.
 */
function computeFrameAudioUniforms({
  activeShader,
  audioActive,
  shaderAudioEnabled = true,
  liveAudio,
  beatCount,
  bpm = 132,
  audioReact = 1.0,
  dt = 0.016,
}) {
  const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
  const react = Number.isFinite(audioReact) && audioReact >= 0 ? audioReact : 1.0;

  if (audioActive && shaderAudioEnabled) {
    const bass = clamp01(liveAudio?.bass ?? 0);
    const mid = clamp01(liveAudio?.mid ?? 0);
    const high = clamp01(liveAudio?.high ?? 0);
    const rms = clamp01(liveAudio?.rms ?? 0);
    const beatPulse = clamp01(liveAudio?.beatPulse ?? 0);

    // Live audio drives tunnel progression dynamically from gentle drift + energy/kicks
    const energyRate = 0.45 + (rms * 1.4 + bass * 1.15 + beatPulse * 1.25) * react;
    const beatDelta = safeDt * energyRate;

    return {
      audio: [bass, mid, high, rms],
      beatPulse,
      audioActive: 1.0,
      audioReact: react,
      beatDelta,
    };
  }

  const baseBeatDelta = safeDt * (bpm / 60.0);

  if (activeShader !== "techno") {
    return {
      audio: [0, 0, 0, 0],
      beatPulse: 0,
      audioActive: 0.0,
      audioReact: react,
      beatDelta: baseBeatDelta,
    };
  }

  // Synthetic techno beat envelopes (4-on-the-floor kick, offbeat synth, 16th hat)
  const bFrac = beatCount - Math.floor(beatCount);
  const offFrac = (beatCount + 0.5) - Math.floor(beatCount + 0.5);
  const hatFrac = (beatCount * 4.0) - Math.floor(beatCount * 4.0);

  const bass = Math.pow(1.0 - bFrac, 3.6);
  const mid = Math.pow(1.0 - offFrac, 2.5) * (0.6 + 0.4 * Math.sin(beatCount * 0.5));
  const high = Math.pow(1.0 - hatFrac, 5.0) * 0.75;
  const rms = clamp01(bass * 0.55 + mid * 0.3 + high * 0.15);

  return {
    audio: [bass, mid, high, rms],
    beatPulse: bass,
    audioActive: 0.0,
    audioReact: react,
    beatDelta: baseBeatDelta,
  };
}

  return { initAudioTexture, uploadAudioTexture, computeFrameAudioUniforms };
  })();
  // --- src/camera-gpu.js ---
  const __mod_src_camera_gpu_js = (() => {
const { clamp01 } = __mod_src_audio_analysis_js;

/**
 * Supported GPU blend modes for compositing the active shader layer over the
 * optional live camera feed.
 * @type {Readonly<{ SCREEN: 0, ADDITIVE: 1, LUMA_KEY: 2, NORMAL: 3, OVERLAY: 4 }>}
 */
const CAMERA_BLEND_MODES = Object.freeze({
  SCREEN: 0,
  ADDITIVE: 1,
  LUMA_KEY: 2,
  NORMAL: 3,
  OVERLAY: 4,
});

/**
 * Default video constraints used when requesting physical camera input.
 * @type {Readonly<{ width: Readonly<{ ideal: number }>, height: Readonly<{ ideal: number }>, facingMode: string }>}
 */
const DEFAULT_VIDEO_CONSTRAINTS = Object.freeze({
  width: Object.freeze({ ideal: 1280 }),
  height: Object.freeze({ ideal: 720 }),
  facingMode: "user",
});

/** Maximum valid blend mode index. */
const MAX_BLEND_MODE = CAMERA_BLEND_MODES.OVERLAY;

/**
 * Offscreen framebuffer and color attachment used to render the active shader
 * before compositing it as a layer on top of the live camera feed.
 * @typedef {Object} ShaderLayerTarget
 * @property {WebGLFramebuffer | null} fbo - Offscreen WebGL2 framebuffer object.
 * @property {WebGLTexture | null} texture - `RGBA8` color attachment texture.
 * @property {number} width - Current attachment width in pixels.
 * @property {number} height - Current attachment height in pixels.
 * @property {number} textureUnit - WebGL texture unit bound to this attachment.
 */

/**
 * Input parameters for computing per-frame camera compositing uniforms.
 * @typedef {Object} FrameCameraUniformParams
 * @property {boolean} cameraActive - `true` when the webcam capture controller is active.
 * @property {boolean} [shaderCameraEnabled=true] - Per-shader opt-in toggle for camera background layering.
 * @property {boolean} [hasFrame=false] - `true` when a decoded video frame has been uploaded to the GPU.
 * @property {number} [opacity=0.75] - Shader layer opacity in `[0, 1]`.
 * @property {number} [blendMode=0] - Integer blend mode index (`0..4`).
 * @property {boolean} [mirror=true] - Whether to horizontally mirror the camera feed (selfie view).
 * @property {boolean | number} [blur=false] - Whether to heavily blur the camera layer beyond recognition (`false`/`0` off, `true`/`1` max privacy blur).
 * @property {number} [videoWidth=0] - Intrinsic camera frame width in pixels.
 * @property {number} [videoHeight=0] - Intrinsic camera frame height in pixels.
 */

/**
 * Per-frame camera compositing state and shader uniform values.
 * @typedef {Object} FrameCameraUniforms
 * @property {boolean} active - `true` when the canvas should render the shader as a layer on top of the camera feed.
 * @property {number} cameraActive - Numeric flag (`1.0` when active, `0.0` otherwise).
 * @property {number} opacity - Clamped shader layer opacity in `[0, 1]`.
 * @property {number} blendMode - Clamped integer blend mode index (`0..4`).
 * @property {number} mirror - Numeric horizontal mirror flag (`1.0` mirrored, `0.0` normal).
 * @property {number} blur - Normalized camera blur strength in `[0, 1]` (`0.0` sharp, `1.0` blurred beyond recognition).
 * @property {[number, number]} videoResolution - Safe `[width, height]` of the camera texture (`>= 1`).
 */

/**
 * Allocates and initializes a `1 x 1` black `RGBA8` camera texture on
 * `TEXTURE1` with `CLAMP_TO_EDGE` wrapping and `LINEAR` filtering.
 *
 * Does not mutate `UNPACK_FLIP_Y_WEBGL`; vertical video orientation is handled
 * in the compositing fragment shader so `TEXTURE0` (audio texture) pixel store
 * state is never affected.
 *
 * @param {WebGL2RenderingContext} gl - Active WebGL2 rendering context.
 * @returns {WebGLTexture | null} The allocated WebGL2 camera texture.
 */
function initCameraTexture(gl) {
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  const initial = new Uint8Array([0, 0, 0, 255]);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    1,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    initial,
  );

  return tex;
}

/**
 * Uploads the current decoded webcam `<video>` frame into the WebGL2 camera
 * texture on `TEXTURE1`. When `generateMipmap` is `true`, switches minification
 * to `LINEAR_MIPMAP_LINEAR` and generates mipmaps so the compositor shader can
 * perform heavy privacy blurring via high-LOD trilinear sampling.
 *
 * @param {WebGL2RenderingContext} gl - Active WebGL2 rendering context.
 * @param {WebGLTexture | null} tex - Camera texture created by {@link initCameraTexture}.
 * @param {TexImageSource & { readyState?: number, videoWidth?: number, videoHeight?: number } | null | undefined} video
 *   Live video element (or `TexImageSource`) to upload.
 * @param {boolean} [generateMipmap=false] - Whether to build mipmaps for ultra-heavy camera blur.
 * @returns {boolean} `true` if a frame was uploaded, `false` if the source was not ready.
 */
function uploadCameraTexture(gl, tex, video, generateMipmap = false) {
  if (!tex || !video) {
    return false;
  }
  if (
    typeof video.readyState === "number" &&
    (video.readyState < 2 || (video.videoWidth ?? 0) <= 0 || (video.videoHeight ?? 0) <= 0)
  ) {
    return false;
  }

  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    video,
  );
  if (generateMipmap) {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
  } else {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  }
  return true;
}

/**
 * Builds mipmaps on the existing `TEXTURE1` camera pixels so Privacy Blur can
 * activate while the feed is paused without uploading a new frame.
 *
 * @param {WebGL2RenderingContext | null | undefined} gl - Active WebGL2 rendering context.
 * @param {WebGLTexture | null | undefined} tex - Camera texture created by {@link initCameraTexture}.
 * @returns {boolean} `true` if mipmaps were generated, `false` if unavailable.
 */
function ensureCameraTextureMipmaps(gl, tex) {
  if (!gl || !tex || typeof gl.generateMipmap !== "function") {
    return false;
  }
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.generateMipmap(gl.TEXTURE_2D);
  return true;
}

/**
 * Resets the WebGL2 camera texture on `TEXTURE1` back to a `1 x 1` black pixel
 * and `LINEAR` filtering so stale webcam pixels are purged when the camera stops.
 *
 * @param {WebGL2RenderingContext} gl - Active WebGL2 rendering context.
 * @param {WebGLTexture | null} tex - Camera texture created by {@link initCameraTexture}.
 * @returns {boolean} `true` if cleared, `false` if `tex` is missing.
 */
function clearCameraTexture(gl, tex) {
  if (!tex) {
    return false;
  }
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  const initial = new Uint8Array([0, 0, 0, 255]);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    1,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    initial,
  );
  return true;
}

/**
 * Allocates an offscreen WebGL2 framebuffer and `RGBA8` color texture on the
 * specified texture unit (default `TEXTURE2`).
 *
 * @param {WebGL2RenderingContext} gl - Active WebGL2 rendering context.
 * @param {number} width - Initial render target width in pixels (`>= 1`).
 * @param {number} height - Initial render target height in pixels (`>= 1`).
 * @param {number} [textureUnit=gl.TEXTURE2] - Texture unit for binding the color attachment.
 * @returns {ShaderLayerTarget} Allocated framebuffer, texture, dimensions, and texture unit.
 */
function createShaderLayerTarget(gl, width, height, textureUnit = gl.TEXTURE2) {
  const safeW = Math.max(1, Math.round(Number.isFinite(width) ? width : 1));
  const safeH = Math.max(1, Math.round(Number.isFinite(height) ? height : 1));
  const unit = textureUnit ?? gl.TEXTURE2;

  const texture = gl.createTexture();
  gl.activeTexture(unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA8,
    safeW,
    safeH,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    null,
  );

  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    texture,
    0,
  );
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);

  return {
    fbo,
    texture,
    width: safeW,
    height: safeH,
    textureUnit: unit,
  };
}

/**
 * Resizes an existing {@link ShaderLayerTarget} color attachment when canvas
 * dimensions change (such as entering or exiting fullscreen).
 *
 * @param {WebGL2RenderingContext} gl - Active WebGL2 rendering context.
 * @param {ShaderLayerTarget} target - Offscreen shader layer target to resize.
 * @param {number} width - New width in pixels (`>= 1`).
 * @param {number} height - New height in pixels (`>= 1`).
 * @param {number} [textureUnit=target?.textureUnit ?? gl.TEXTURE2] - Texture unit for resizing.
 * @returns {boolean} `true` if storage was reallocated, `false` if already matching.
 */
function resizeShaderLayerTarget(
  gl,
  target,
  width,
  height,
  textureUnit = target?.textureUnit ?? gl.TEXTURE2,
) {
  const safeW = Math.max(1, Math.round(Number.isFinite(width) ? width : 1));
  const safeH = Math.max(1, Math.round(Number.isFinite(height) ? height : 1));

  if (!target || !target.texture || (target.width === safeW && target.height === safeH)) {
    return false;
  }

  const unit = textureUnit ?? gl.TEXTURE2;
  gl.activeTexture(unit);
  gl.bindTexture(gl.TEXTURE_2D, target.texture);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA8,
    safeW,
    safeH,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    null,
  );
  gl.bindTexture(gl.TEXTURE_2D, null);

  target.width = safeW;
  target.height = safeH;
  return true;
}

/**
 * Computes the per-frame camera layer compositing state and sanitized WebGL2
 * uniform values.
 *
 * Camera compositing is active only when the camera stream is live, the active
 * shader has not opted out via its per-shader toggle, and a decoded video frame
 * is available.
 *
 * @param {FrameCameraUniformParams} params - Camera capture state and UI layer settings.
 * @returns {FrameCameraUniforms} Sanitized per-frame compositing state and uniforms.
 */
function computeFrameCameraUniforms({
  cameraActive,
  shaderCameraEnabled = true,
  hasFrame = false,
  opacity = 0.75,
  blendMode = CAMERA_BLEND_MODES.SCREEN,
  mirror = true,
  blur = false,
  videoWidth = 0,
  videoHeight = 0,
}) {
  const active = Boolean(cameraActive && shaderCameraEnabled && hasFrame);
  const clampedOpacity = clamp01(opacity);
  const parsedBlend = Number.isFinite(blendMode) ? Math.trunc(blendMode) : 0;
  const clampedBlend = Math.max(0, Math.min(MAX_BLEND_MODE, parsedBlend));
  const blurStrength = typeof blur === "boolean" ? (blur ? 1.0 : 0.0) : clamp01(blur);
  const safeW = Number.isFinite(videoWidth) && videoWidth > 0 ? videoWidth : 1;
  const safeH = Number.isFinite(videoHeight) && videoHeight > 0 ? videoHeight : 1;

  return {
    active,
    cameraActive: active ? 1.0 : 0.0,
    opacity: clampedOpacity,
    blendMode: clampedBlend,
    mirror: mirror ? 1.0 : 0.0,
    blur: blurStrength,
    videoResolution: [safeW, safeH],
  };
}

  return { CAMERA_BLEND_MODES, DEFAULT_VIDEO_CONSTRAINTS, initCameraTexture, uploadCameraTexture, ensureCameraTextureMipmaps, clearCameraTexture, createShaderLayerTarget, resizeShaderLayerTarget, computeFrameCameraUniforms };
  })();
  // --- src/shaders/avatar-shaders.js ---
  const __mod_src_shaders_avatar_shaders_js = (() => {
/**
 * Supported personal avatar shader identifiers.
 * @type {readonly ["voice", "singularity", "horizon", "custom"]}
 */
const AVATAR_SHADER_IDS = Object.freeze(["voice", "singularity", "horizon", "custom"]);

/**
 * Default camera steering and altitude parameters for the **Sonic Horizon** shader.
 * @type {Readonly<{ x: number, y: number, altitude: number }>}
 */
const DEFAULT_HORIZON_CAMERA = Object.freeze({
  x: 0,
  y: 0,
  altitude: 1.55,
});

/**
 * Default orbit camera parameters for the **Custom AI** shader.
 * @type {Readonly<{ yaw: number, pitch: number, distance: number }>}
 */
const DEFAULT_CUSTOM_CAMERA = Object.freeze({
  yaw: 0.0,
  pitch: 0.12,
  distance: 3.6,
});

/**
 * Default orbit camera parameters for the **Singularity** shader.
 * @type {Readonly<{ yaw: number, pitch: number, distance: number }>}
 */
const DEFAULT_SINGULARITY_CAMERA = Object.freeze({
  yaw: 0.0,
  pitch: 0.21,
  distance: 8.2,
});

/**
 * Default orbit camera parameters for the **Voice Orb** shader.
 * @type {Readonly<{ yaw: number, pitch: number, distance: number }>}
 */
const DEFAULT_VOICE_CAMERA = Object.freeze({
  yaw: 0.0,
  pitch: 0.08,
  distance: 3.35,
});

/**
 * Display metadata, palette names, and parameter bounds for avatar shaders.
 */
const AVATAR_SHADER_META = Object.freeze({
  voice: Object.freeze({
    id: "voice",
    name: "Voice Orb",
    shortDescription:
      "Calm studio-lit 3D liquid glass sphere tuned for voice calls with silence dimming.",
    palettes: Object.freeze([
      "Studio Azure",
      "Aurora Silk",
      "Warm Amber",
      "Iridescent Pearl",
    ]),
    params: Object.freeze({
      fluid: Object.freeze({ min: 0.3, max: 2.0, step: 0.05, default: 1.0 }),
      glow: Object.freeze({ min: 0.3, max: 2.0, step: 0.05, default: 1.0 }),
      palette: Object.freeze({ min: 0, max: 3, default: 0 }),
    }),
  }),
  singularity: Object.freeze({
    id: "singularity",
    name: "Singularity",
    shortDescription:
      "Relativistic black hole with gravitational lensing and FFT-driven accretion disk.",
    palettes: Object.freeze([
      "Gargantua Gold",
      "Quasar Cyan",
      "Event Crimson",
      "Void Violet",
    ]),
    params: Object.freeze({
      spin: Object.freeze({ min: 0.2, max: 2.5, step: 0.05, default: 1.0 }),
      gravity: Object.freeze({ min: 0.5, max: 1.8, step: 0.05, default: 1.0 }),
      palette: Object.freeze({ min: 0, max: 3, default: 0 }),
    }),
  }),
  horizon: Object.freeze({
    id: "horizon",
    name: "Sonic Horizon",
    shortDescription:
      "Raymarched retro-futuristic wireframe canyon & sunset/midnight moon sculpted by live FFT.",
    palettes: Object.freeze([
      "Synthwave Sunset",
      "Cyber Teal",
      "Solar Flare",
      "Aurora Borealis",
      "Midnight Moon (Night)",
    ]),
    params: Object.freeze({
      speed: Object.freeze({ min: 0.2, max: 2.5, step: 0.05, default: 1.0 }),
      peaks: Object.freeze({ min: 0.4, max: 2.2, step: 0.05, default: 1.0 }),
      palette: Object.freeze({ min: 0, max: 4, default: 0 }),
    }),
  }),
  custom: Object.freeze({
    id: "custom",
    name: "Custom AI",
    shortDescription:
      "User-described WebGL2 GLSL ES 3.00 fragment shader generated by an external LLM.",
    palettes: Object.freeze([]),
    params: Object.freeze({}),
  }),
});

/**
 * Shared fullscreen triangle vertex shader using `gl_VertexID`.
 * @type {string}
 */
const VERTEX_SHADER = `#version 300 es
const vec2 POS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2( 3.0, -1.0),
  vec2(-1.0,  3.0)
);

void main() {
  gl_Position = vec4(POS[gl_VertexID], 0.0, 1.0);
}
`;

/**
 * Fragment Shader: Sonic Horizon — Raymarched FFT Terrain & Oscilloscope Sky.
 * @type {string}
 */
const HORIZON_FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform vec2      u_resolution;
uniform float     u_time;
uniform vec4      u_audio;       // x: bass, y: mid, z: high, w: rms
uniform float     u_beatPulse;   // onset/kick impulse (0..1)
uniform float     u_audioActive; // 0.0 off, 1.0 live audio
uniform float     u_audioReact;  // reactivity multiplier
uniform sampler2D u_audioTex;    // 512x2: row 0 = FFT spectrum, row 1 = waveform
uniform vec2      u_steer;       // camera pan/tilt offset
uniform float     u_speed;       // forward cruise speed
uniform float     u_peaks;       // mountain elevation multiplier
uniform float     u_altitude;    // scroll-adjusted camera height
uniform int       u_palette;     // color palette index

out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float noise2D(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.55;
  for (int i = 0; i < 3; i++) {
    float n = noise2D(p);
    // Ridged noise for crisp crystalline mountain crests
    v += a * (1.0 - abs(n * 2.0 - 1.0));
    p = p * 2.07 + vec2(17.3, 9.2);
    a *= 0.48;
  }
  return v;
}

void getHorizonPalette(
  int id,
  out vec3 skyTop,
  out vec3 skyHorizon,
  out vec3 sunTop,
  out vec3 sunBot,
  out vec3 gridCol,
  out vec3 peakCol
) {
  if (id == 0) {
    // Synthwave Sunset
    skyTop     = vec3(0.03, 0.02, 0.11);
    skyHorizon = vec3(0.36, 0.06, 0.34);
    sunTop     = vec3(1.00, 0.88, 0.25);
    sunBot     = vec3(1.00, 0.12, 0.48);
    gridCol    = vec3(0.08, 0.90, 1.00);
    peakCol    = vec3(1.00, 0.16, 0.64);
  } else if (id == 1) {
    // Cyber Teal
    skyTop     = vec3(0.01, 0.04, 0.09);
    skyHorizon = vec3(0.04, 0.26, 0.34);
    sunTop     = vec3(0.75, 1.00, 0.98);
    sunBot     = vec3(0.05, 0.72, 1.00);
    gridCol    = vec3(0.15, 1.00, 0.85);
    peakCol    = vec3(0.10, 0.62, 1.00);
  } else if (id == 2) {
    // Solar Flare
    skyTop     = vec3(0.06, 0.015, 0.02);
    skyHorizon = vec3(0.42, 0.10, 0.04);
    sunTop     = vec3(1.00, 0.96, 0.72);
    sunBot     = vec3(1.00, 0.28, 0.04);
    gridCol    = vec3(1.00, 0.56, 0.12);
    peakCol    = vec3(1.00, 0.16, 0.10);
  } else if (id == 3) {
    // Aurora Borealis
    skyTop     = vec3(0.02, 0.03, 0.10);
    skyHorizon = vec3(0.08, 0.24, 0.32);
    sunTop     = vec3(0.60, 1.00, 0.78);
    sunBot     = vec3(0.42, 0.26, 1.00);
    gridCol    = vec3(0.32, 1.00, 0.62);
    peakCol    = vec3(0.62, 0.34, 1.00);
  } else {
    // Midnight Moon (Nighttime)
    skyTop     = vec3(0.004, 0.007, 0.022);
    skyHorizon = vec3(0.032, 0.068, 0.145);
    sunTop     = vec3(0.95, 0.97, 1.00);
    sunBot     = vec3(0.58, 0.72, 0.92);
    gridCol    = vec3(0.38, 0.76, 1.00);
    peakCol    = vec3(0.52, 0.56, 0.96);
  }
}

float terrainHeight(vec2 xz, float audioOn, float bass, float mid) {
  float valley = smoothstep(0.65, 4.4, abs(xz.x));
  float ridge = pow(fbm(xz * 0.23), 1.4) * 2.85;

  // Live FFT spectrum sculpts mountain elevation across lateral distance & depth
  float freqU = clamp(abs(xz.x) * 0.052 + fract(abs(xz.y) * 0.022) * 0.18 + 0.015, 0.01, 0.99);
  float spec = texture(u_audioTex, vec2(freqU, 0.25)).r;
  float audioLift = (spec * 2.55 + bass * 0.55 + mid * 0.35) * audioOn;

  // Subtle floor undulation in the central canyon
  float floorWave = (0.04 + 0.14 * bass * audioOn) * sin(xz.y * 0.9 - u_time * 2.2) * (1.0 - valley);
  return (valley * (ridge + audioLift) + floorWave) * u_peaks;
}

vec3 calcTerrainNormal(vec2 xz, float audioOn, float bass, float mid) {
  float e = 0.09;
  float hL = terrainHeight(xz - vec2(e, 0.0), audioOn, bass, mid);
  float hR = terrainHeight(xz + vec2(e, 0.0), audioOn, bass, mid);
  float hD = terrainHeight(xz - vec2(0.0, e), audioOn, bass, mid);
  float hU = terrainHeight(xz + vec2(0.0, e), audioOn, bass, mid);
  return normalize(vec3(hL - hR, 2.0 * e, hD - hU));
}

vec3 acesToneMap(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / u_resolution.y;

  float audioOn = u_audioActive * u_audioReact;
  float bass = u_audio.x;
  float mid  = u_audio.y;
  float high = u_audio.z;
  float kick = max(bass, u_beatPulse);

  vec3 skyTop, skyHorizon, sunTop, sunBot, gridCol, peakCol;
  getHorizonPalette(u_palette, skyTop, skyHorizon, sunTop, sunBot, gridCol, peakCol);

  // Camera flying smoothly over the canyon floor
  float zTravel = u_time * 3.6 * u_speed;
  vec3 ro = vec3(u_steer.x * 1.9, u_altitude + 0.12 * kick * audioOn, zTravel);
  vec3 target = vec3(u_steer.x * 3.4, u_altitude - 0.18 + u_steer.y * 1.4, zTravel + 8.0);

  vec3 cw = normalize(target - ro);
  vec3 cu = normalize(cross(cw, vec3(0.0, 1.0, 0.0)));
  vec3 cv = cross(cu, cw);
  float fov = 1.35 - clamp(0.12 * kick * audioOn, 0.0, 0.28);
  vec3 rd = normalize(uv.x * cu + uv.y * cv + fov * cw);

  bool isNight = (u_palette == 4);

  // --- Sky backdrop, stars, sun/moon & live oscilloscope horizon ---
  float skyT = clamp(rd.y * 1.85 + 0.18, 0.0, 1.0);
  vec3 sky = mix(skyHorizon, skyTop, pow(skyT, 0.65));

  // Crisp twinkling starfield in upper sky (denser & brighter in Midnight Moon nighttime variant)
  if (rd.y > 0.015) {
    vec2 starUv = (rd.xy / max(rd.z, 0.25)) * (isNight ? 32.0 : 28.0);
    vec2 cell = floor(starUv);
    vec2 f = fract(starUv) - 0.5;
    float rnd = hash21(cell);
    float starThresh = isNight ? 0.915 : 0.965;
    if (rnd > starThresh) {
      float twinkle = 0.55 + 0.45 * sin(u_time * (2.5 + 6.0 * rnd) + rnd * 62.0);
      float star = exp(-65.0 * dot(f, f)) * smoothstep(0.015, 0.22, rd.y);
      float nightBoost = isNight ? 1.45 : 1.0;
      sky += vec3(0.88, 0.94, 1.0) * star * twinkle * nightBoost * (0.75 + 0.65 * high * audioOn);
    }
    if (isNight) {
      // Secondary faint deep-sky star layer
      vec2 fineUv = (rd.xy / max(rd.z, 0.25)) * 64.0 + vec2(11.7, 5.3);
      vec2 fCell = floor(fineUv);
      vec2 ff = fract(fineUv) - 0.5;
      float fRnd = hash21(fCell);
      if (fRnd > 0.955) {
        float fineStar = exp(-85.0 * dot(ff, ff)) * smoothstep(0.03, 0.30, rd.y);
        sky += vec3(0.75, 0.85, 1.0) * fineStar * (0.45 + 0.45 * high * audioOn);
      }
    }
  }

  // Retro-futuristic sun or serene full moon on the horizon
  vec2 sunCenter = vec2(-u_steer.x * 0.14, (isNight ? 0.21 : 0.16) - u_steer.y * 0.12);
  vec2 sunUv = uv - sunCenter;
  float sunDist = length(sunUv);
  float sunR = (isNight ? 0.165 : 0.21) + (isNight ? 0.018 : 0.028) * kick * audioOn;

  // Volumetric solar / lunar halo
  float haloFalloff = isNight ? 6.4 : 4.8;
  float sunHalo = exp(-haloFalloff * sunDist) * (isNight ? (0.34 + 0.32 * kick * audioOn) : (0.45 + 0.45 * kick * audioOn));
  sky += mix(sunBot, sunTop, 0.5) * sunHalo;

  if (sunDist < sunR) {
    float edge = smoothstep(sunR, sunR - 0.008, sunDist);
    if (isNight) {
      // Luminous Full Moon with spherical limb shading and subtle lunar maria craters
      vec2 mCoord = sunUv / max(sunR, 1e-4);
      float zSphere = sqrt(max(0.0, 1.0 - dot(mCoord, mCoord)));
      float maria = fbm(mCoord * 3.4 + vec2(1.6, -0.9));
      float craters = smoothstep(0.32, 0.78, maria);
      vec3 moonCol = mix(sunBot * 0.82, sunTop, 0.35 + 0.65 * craters);
      moonCol *= (0.72 + 0.38 * zSphere) * (1.05 + 0.28 * kick * audioOn);
      sky = mix(sky, moonCol, edge);
    } else {
      // Sliced retro-futuristic sun disc
      float grad = clamp((sunUv.y + sunR) / (2.0 * sunR), 0.0, 1.0);
      vec3 discCol = mix(sunBot, sunTop, grad);
      float sliceMask = 1.0;
      if (sunUv.y < 0.02) {
        float stripe = fract((sunUv.y - u_time * 0.045) * 26.0);
        float cut = mix(0.48, 0.08, clamp((sunUv.y + sunR) / (sunR + 0.02), 0.0, 1.0));
        sliceMask = smoothstep(cut - 0.06, cut + 0.06, stripe);
      }
      sky = mix(sky, discCol * (1.2 + 0.4 * kick * audioOn), edge * sliceMask);
    }
  }

  // Live oscilloscope waveform ribbon across the horizon & solar ring
  if (audioOn > 0.001) {
    float waveU = clamp(uv.x * 0.52 + 0.5, 0.01, 0.99);
    float wave = (texture(u_audioTex, vec2(waveU, 0.75)).r - 0.5) * 2.0;
    float waveY = 0.03 + wave * 0.13 * audioOn;
    float waveGlow = exp(-95.0 * abs(uv.y - waveY));
    sky += mix(gridCol, sunTop, 0.45) * waveGlow * (0.65 + 0.65 * mid) * audioOn;

    // Harmonic waveform ring hugging the sun
    float sunAng = abs(atan(sunUv.y, sunUv.x)) / 3.14159265;
    float sunSpec = texture(u_audioTex, vec2(clamp(sunAng * 0.65 + 0.02, 0.01, 0.99), 0.25)).r;
    float ringDist = abs(sunDist - (sunR + 0.035 + 0.06 * sunSpec * audioOn));
    sky += mix(peakCol, sunTop, 0.5) * exp(-70.0 * ringDist) * (0.25 + 0.65 * sunSpec) * audioOn;
  }

  vec3 col = sky;

  // --- Raymarch the FFT-sculpted heightfield terrain ---
  if (rd.y < 0.24) {
    float t = 0.2;
    float tMax = 44.0;
    float prevT = t;
    bool hit = false;

    for (int i = 0; i < 64; i++) {
      vec3 p = ro + rd * t;
      float h = terrainHeight(p.xz, audioOn, bass, mid);
      float diff = p.y - h;
      if (diff < 0.02) {
        hit = true;
        // Binary refinement for crisp wireframe lines
        float lo = prevT;
        float hi = t;
        for (int j = 0; j < 3; j++) {
          float midT = 0.5 * (lo + hi);
          vec3 pm = ro + rd * midT;
          if (pm.y - terrainHeight(pm.xz, audioOn, bass, mid) > 0.0) {
            lo = midT;
          } else {
            hi = midT;
          }
        }
        t = 0.5 * (lo + hi);
        break;
      }
      prevT = t;
      t += max(0.08, diff * 0.52);
      if (t > tMax) break;
    }

    if (hit) {
      vec3 p = ro + rd * t;
      vec3 n = calcTerrainNormal(p.xz, audioOn, bass, mid);
      vec3 v = -rd;

      // Crisp perspective wireframe grid on valley floor and mountain slopes
      vec2 gridCell = abs(fract(p.xz * 0.85 - 0.5) - 0.5) / max(0.012, 0.016 + 0.0018 * t);
      float gridLine = 1.0 - smoothstep(0.0, 1.35, min(gridCell.x, gridCell.y));

      // Height-based peak accent & live spectral contour highlight
      float elev = clamp(p.y / (2.6 * max(u_peaks, 0.4)), 0.0, 1.0);
      float freqU = clamp(abs(p.x) * 0.052 + 0.02, 0.01, 0.99);
      float localSpec = texture(u_audioTex, vec2(freqU, 0.25)).r * audioOn;

      vec3 sunDir = normalize(vec3(-u_steer.x * 0.35, 0.26, 1.0));
      float diffLight = max(dot(n, sunDir), 0.0);
      vec3 hVec = normalize(sunDir + v);
      float specLight = pow(max(dot(n, hVec), 0.0), 36.0);
      float fresnel = pow(1.0 - max(dot(n, v), 0.0), 3.0);

      vec3 terrainMat = vec3(0.018, 0.014, 0.042);
      vec3 lit = terrainMat + terrainMat * skyHorizon * diffLight * 1.4;
      lit += mix(sunBot, sunTop, 0.5) * specLight * (0.55 + 0.65 * high * audioOn);
      lit += mix(gridCol, peakCol, elev) * fresnel * (0.28 + 0.45 * kick * audioOn);

      vec3 wireCol = mix(gridCol, peakCol, smoothstep(0.15, 0.85, elev));
      lit += wireCol * gridLine * (0.75 + 0.95 * kick * audioOn + 0.85 * localSpec);

      // Luminous mountain ridge crest glow
      lit += peakCol * pow(elev, 2.1) * (0.22 + 0.85 * localSpec + 0.35 * mid * audioOn);

      float fog = 1.0 - exp(-0.0024 * t * t);
      col = mix(lit, skyHorizon * (0.85 + 0.35 * kick * audioOn), clamp(fog, 0.0, 1.0));
    }
  }

  // Filmic tone mapping, gamma, and gentle vignette
  col = acesToneMap(col * 1.08);
  col = pow(col, vec3(1.0 / 2.2));
  col *= 1.0 - 0.22 * dot(uv, uv);

  fragColor = vec4(col, 1.0);
}
`;

/**
 * Fragment Shader: Singularity — Relativistic Black Hole & Accretion Disk.
 * @type {string}
 */
const SINGULARITY_FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform vec2      u_resolution;
uniform float     u_time;
uniform vec2      u_angles;      // yaw, pitch orbit angles
uniform float     u_distance;    // camera orbit distance
uniform float     u_spin;        // accretion disk swirl speed
uniform float     u_gravity;     // spacetime lensing strength
uniform int       u_palette;     // color palette index
uniform vec4      u_audio;       // x: bass, y: mid, z: high, w: rms
uniform float     u_beatPulse;   // onset/kick impulse (0..1)
uniform float     u_audioActive; // 0.0 off, 1.0 live audio
uniform float     u_audioReact;  // reactivity multiplier
uniform sampler2D u_audioTex;    // 512x2: row 0 = FFT spectrum, row 1 = waveform

out vec4 fragColor;

const float PI  = 3.14159265;
const float TAU = 6.28318530;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float noise2D(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbmDisk(vec2 p) {
  float v = 0.0;
  float a = 0.55;
  for (int i = 0; i < 3; i++) {
    v += a * noise2D(p);
    p = p * 2.15 + vec2(13.1, 7.7);
    a *= 0.48;
  }
  return v;
}

void getSingularityPalette(int id, out vec3 cCore, out vec3 cMid, out vec3 cOuter, out vec3 cNebula) {
  if (id == 0) {
    // Gargantua Gold
    cCore   = vec3(1.00, 0.95, 0.84);
    cMid    = vec3(1.00, 0.52, 0.12);
    cOuter  = vec3(0.55, 0.12, 0.03);
    cNebula = vec3(0.14, 0.10, 0.18);
  } else if (id == 1) {
    // Quasar Cyan
    cCore   = vec3(0.90, 0.99, 1.00);
    cMid    = vec3(0.10, 0.78, 1.00);
    cOuter  = vec3(0.04, 0.18, 0.58);
    cNebula = vec3(0.06, 0.14, 0.22);
  } else if (id == 2) {
    // Event Crimson
    cCore   = vec3(1.00, 0.88, 0.72);
    cMid    = vec3(1.00, 0.16, 0.12);
    cOuter  = vec3(0.42, 0.02, 0.08);
    cNebula = vec3(0.18, 0.05, 0.09);
  } else {
    // Void Violet
    cCore   = vec3(0.96, 0.88, 1.00);
    cMid    = vec3(0.74, 0.22, 1.00);
    cOuter  = vec3(0.20, 0.05, 0.55);
    cNebula = vec3(0.11, 0.06, 0.20);
  }
}

vec3 sampleStarfield(vec3 dir, vec3 cNebula, vec3 cMid, float high, float audioOn) {
  // Spherical grid projection of deflected ray direction so stars warp into Einstein arcs
  float theta = atan(dir.z, dir.x);
  float phi   = asin(clamp(dir.y, -1.0, 1.0));
  vec2 sp = vec2(theta, phi) * vec2(26.0, 26.0);
  vec2 cell = floor(sp);
  vec2 f = fract(sp) - 0.5;

  vec3 bg = vec3(0.004, 0.006, 0.012);

  // Subtle galactic dust band
  float band = exp(-5.5 * abs(dir.y * 0.85 + dir.x * 0.28));
  float dust = fbmDisk(vec2(theta * 2.2, phi * 3.5));
  bg += cNebula * band * (0.25 + 0.75 * dust);

  float rnd = hash21(cell);
  if (rnd > 0.945) {
    vec2 jitter = vec2(hash21(cell + 11.3), hash21(cell + 27.9)) - 0.5;
    float d = length(f - jitter * 0.55);
    float twinkle = 0.65 + 0.35 * sin(u_time * (2.0 + 6.0 * rnd) + rnd * 50.0);
    float star = exp(-70.0 * d * d) * smoothstep(0.945, 0.995, rnd);
    vec3 starTint = mix(vec3(0.80, 0.88, 1.00), mix(vec3(1.0, 0.92, 0.82), cMid, 0.35), hash31(vec3(cell, 1.0)));
    bg += starTint * star * twinkle * (1.2 + 0.9 * high * audioOn);
  }
  return bg;
}

vec3 acesToneMap(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / u_resolution.y;

  float audioOn = u_audioActive * u_audioReact;
  float bass = u_audio.x;
  float mid  = u_audio.y;
  float high = u_audio.z;
  float kick = max(bass, u_beatPulse);

  vec3 cCore, cMid, cOuter, cNebula;
  getSingularityPalette(u_palette, cCore, cMid, cOuter, cNebula);

  // Orbit camera with subtle bass/onset breathing
  float effDist = max(3.6, u_distance - (0.38 * bass + 0.26 * u_beatPulse) * audioOn);
  float yaw = u_angles.x;
  float pitch = u_angles.y;
  vec3 ro = effDist * vec3(
    cos(pitch) * sin(yaw),
    sin(pitch),
    cos(pitch) * cos(yaw)
  );

  vec3 cw = normalize(-ro);
  vec3 cu = normalize(cross(cw, vec3(0.0, 1.0, 0.0)));
  vec3 cv = cross(cu, cw);
  float fov = 1.48 - clamp(0.10 * kick * audioOn, 0.0, 0.24);
  vec3 rd = normalize(uv.x * cu + uv.y * cv + fov * cw);

  // Live waveform modulation around the photon/Einstein ring
  float screenAng = abs(atan(uv.y, uv.x)) / PI;
  float ringWave = (texture(u_audioTex, vec2(clamp(screenAng, 0.01, 0.99), 0.75)).r - 0.5) * 2.0;

  float rs = 1.0 + 0.06 * bass * audioOn;
  float photonR = rs * (1.48 + 0.08 * ringWave * audioOn);

  vec3 p = ro;
  vec3 accum = vec3(0.0);
  float transmittance = 1.0;
  bool absorbed = false;
  float minR = 1e6;

  // Curved-spacetime volumetric raymarch
  for (int i = 0; i < 96; i++) {
    float r = length(p);
    minR = min(minR, r);

    if (r < rs * 1.02) {
      absorbed = true;
      break;
    }
    if (r > 22.0) {
      break;
    }

    float stepSize = clamp(r * 0.095, 0.045, 0.38);

    // Gravitational deflection bends light around the singularity
    float grav = (1.65 * u_gravity + 0.32 * kick * audioOn) * stepSize / max(r * r * r, 0.24);
    rd = normalize(rd - p * grav);

    // Volumetric accretion disk accumulation near the equatorial plane (y = 0)
    float diskInner = rs * 1.36;
    float diskOuter = 6.2;
    if (r > diskInner && r < diskOuter) {
      float diskHalfH = 0.09 + 0.032 * r + 0.055 * bass * audioOn;
      float vertFalloff = exp(-(p.y * p.y) / max(diskHalfH * diskHalfH, 0.002));

      if (vertFalloff > 0.015) {
        float radialT = clamp((r - diskInner) / (diskOuter - diskInner), 0.0, 1.0);
        float radialMask = smoothstep(0.0, 0.12, radialT) * (1.0 - smoothstep(0.55, 1.0, radialT));

        // Keplerian differential swirl + spiral filament turbulence
        float angle = atan(p.z, p.x);
        float swirl = angle + u_time * u_spin * (2.5 / pow(r, 0.72)) + 2.8 / (r + 0.3);
        vec2 spiralUv = vec2(cos(swirl), sin(swirl)) * (r * 0.72) + vec2(r * 1.6, -u_time * 0.35 * u_spin);
        float filaments = fbmDisk(spiralUv);
        float bands = 0.55 + 0.45 * sin(r * 7.5 - u_time * 2.2 * u_spin + filaments * 5.0);

        // Map disk radius to live FFT spectrum (bass inner -> highs outer)
        float freqU = clamp(radialT * 0.78 + 0.02, 0.01, 0.99);
        float spec = texture(u_audioTex, vec2(freqU, 0.25)).r;
        float audioBoost = 1.0 + (1.65 * spec + 0.55 * mid + 0.45 * kick) * audioOn;

        // Relativistic Doppler beaming (approaching side glows hotter/brighter)
        vec3 tangent = normalize(vec3(-p.z, 0.0, p.x));
        float doppler = clamp(dot(tangent, -rd), -1.0, 1.0);
        float beaming = 0.72 + 0.52 * doppler;

        vec3 diskCol = mix(cCore, cMid, smoothstep(0.02, 0.42, radialT));
        diskCol = mix(diskCol, cOuter, smoothstep(0.38, 0.95, radialT));
        diskCol = mix(diskCol, cCore, clamp(doppler * 0.35 + spec * 0.35 * audioOn, 0.0, 0.85));

        float density = vertFalloff * radialMask * (0.35 + 0.95 * filaments * bands);
        float emission = density * beaming * audioBoost * stepSize * 0.95;

        accum += diskCol * emission * transmittance;
        transmittance *= exp(-density * stepSize * 0.42);
        if (transmittance < 0.02) break;
      }
    }

    // Subtle photon-sphere corona glow
    float photonDelta = abs(r - photonR);
    float corona = exp(-12.0 * photonDelta) * stepSize * (0.14 + 0.28 * kick * audioOn);
    accum += mix(cMid, cCore, 0.65) * corona * transmittance;

    p += rd * stepSize;
  }

  vec3 col = accum;

  // Escaped rays sample the gravitationally bent background starfield
  if (!absorbed) {
    col += sampleStarfield(rd, cNebula, cMid, high, audioOn) * transmittance;
  }

  // Razor-sharp Einstein / photon ring hug right around the black hole shadow
  float ringGlow = exp(-26.0 * abs(minR - photonR));
  col += mix(cMid, cCore, 0.7) * ringGlow * (0.38 + (0.65 * kick + 0.35 * abs(ringWave)) * audioOn);

  // Filmic tone mapping, gamma, and subtle vignette
  col = acesToneMap(col * 1.15);
  col = pow(col, vec3(1.0 / 2.2));
  col *= 1.0 - 0.18 * dot(uv, uv);

  fragColor = vec4(col, 1.0);
}
`;

/**
 * Fragment Shader: Voice Orb — Calm Studio Liquid Sphere for Voice Calls.
 * @type {string}
 */
const VOICE_ORB_FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform vec2      u_resolution;
uniform float     u_time;
uniform vec2      u_angles;      // gentle orbit yaw, pitch
uniform float     u_distance;    // camera zoom distance
uniform float     u_fluid;       // organic liquid fluidity multiplier
uniform float     u_glow;        // aura & ring glow intensity
uniform int       u_palette;     // studio palette index
uniform vec4      u_audio;       // x: bass, y: mid, z: high, w: rms
uniform float     u_beatPulse;   // onset/syllable transient (0..1)
uniform float     u_audioActive; // 0.0 idle, 1.0 live audio
uniform float     u_audioReact;  // reactivity multiplier
uniform sampler2D u_audioTex;    // 512x2: row 0 = FFT spectrum, row 1 = waveform

out vec4 fragColor;

const float PI = 3.14159265;

void getVoicePalette(
  int id,
  out vec3 bgDeep,
  out vec3 bgSoft,
  out vec3 cPrimary,
  out vec3 cSecondary,
  out vec3 cHighlight
) {
  if (id == 0) {
    // Studio Azure — crisp, calm cobalt & sky blue
    bgDeep     = vec3(0.014, 0.020, 0.038);
    bgSoft     = vec3(0.042, 0.075, 0.145);
    cPrimary   = vec3(0.14, 0.56, 1.00);
    cSecondary = vec3(0.32, 0.88, 1.00);
    cHighlight = vec3(0.88, 0.96, 1.00);
  } else if (id == 1) {
    // Aurora Silk — tranquil emerald teal & lavender mist
    bgDeep     = vec3(0.012, 0.024, 0.032);
    bgSoft     = vec3(0.045, 0.105, 0.120);
    cPrimary   = vec3(0.12, 0.86, 0.72);
    cSecondary = vec3(0.58, 0.44, 1.00);
    cHighlight = vec3(0.90, 0.98, 0.96);
  } else if (id == 2) {
    // Warm Amber — cozy podcast rose-gold & cream
    bgDeep     = vec3(0.026, 0.016, 0.020);
    bgSoft     = vec3(0.110, 0.055, 0.058);
    cPrimary   = vec3(1.00, 0.48, 0.34);
    cSecondary = vec3(1.00, 0.76, 0.44);
    cHighlight = vec3(1.00, 0.96, 0.90);
  } else {
    // Iridescent Pearl — sleek opal pastel on charcoal
    bgDeep     = vec3(0.018, 0.018, 0.026);
    bgSoft     = vec3(0.068, 0.065, 0.095);
    cPrimary   = vec3(0.68, 0.74, 1.00);
    cSecondary = vec3(0.96, 0.62, 0.88);
    cHighlight = vec3(0.97, 0.98, 1.00);
  }
}

vec2 intersectSphere(vec3 ro, vec3 rd, float rad) {
  float b = dot(ro, rd);
  float c = dot(ro, ro) - rad * rad;
  float h = b * b - c;
  if (h < 0.0) return vec2(-1.0);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}

// Smooth organic fluid wave field tailored for human voice syllables
float liquidField(vec3 p, float t, float speech) {
  float w1 = sin(p.x * 2.6 + t * 1.15) * cos(p.y * 2.4 - t * 0.95) * sin(p.z * 2.5 + t * 0.80);
  float w2 = sin((p.x - p.y) * 4.2 - t * 1.65) * cos((p.y + p.z) * 3.8 + t * 1.35);
  float w3 = cos(length(p.xy) * 5.2 - t * (1.8 + 1.4 * speech));
  return w1 * 0.52 + w2 * 0.32 + w3 * 0.16;
}

float orbSDF(vec3 p, float t, float speech, float audioOn) {
  float r = length(p);
  vec3 dir = p / max(r, 1e-4);

  // Serene idle breathing + expressive expansion when speaking
  float baseR = 0.86 + 0.022 * sin(t * 1.4) + 0.14 * speech;

  // Fluid spherical harmonic ripples
  float fluidAmp = (0.026 + 0.115 * speech) * u_fluid;
  float ripple = liquidField(dir * 1.15, t * (0.85 + 0.45 * u_fluid), speech) * fluidAmp;

  // Map human vocal frequencies (row 0) & live speech waveform (row 1) smoothly across orb
  float latU = clamp(dir.y * 0.5 + 0.5, 0.02, 0.98);
  float azimU = abs(atan(dir.z, dir.x)) / PI;
  float vocalSpec = texture(u_audioTex, vec2(clamp(0.025 + 0.36 * latU, 0.01, 0.99), 0.25)).r;
  float vocalWave = (texture(u_audioTex, vec2(clamp(azimU, 0.01, 0.99), 0.75)).r - 0.5) * 2.0;

  float voiceDisp = (vocalSpec * 0.095 + vocalWave * 0.065) * audioOn * u_fluid;

  return r - (baseR + ripple + voiceDisp);
}

vec3 calcOrbNormal(vec3 p, float t, float speech, float audioOn) {
  const vec2 e = vec2(0.0025, -0.0025);
  return normalize(
    e.xyy * orbSDF(p + e.xyy, t, speech, audioOn) +
    e.yyx * orbSDF(p + e.yyx, t, speech, audioOn) +
    e.yxy * orbSDF(p + e.yxy, t, speech, audioOn) +
    e.xxx * orbSDF(p + e.xxx, t, speech, audioOn)
  );
}

vec3 acesToneMap(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / u_resolution.y;

  float audioOn = u_audioActive * u_audioReact;
  float bass = u_audio.x;
  float mid  = u_audio.y;
  float high = u_audio.z;
  float rms  = u_audio.w;

  // Speech-tuned vocal envelope emphasizing vocal fundamentals, formants, and RMS
  float speech = clamp((mid * 0.58 + rms * 0.68 + bass * 0.24 + high * 0.18 + u_beatPulse * 0.16) * audioOn, 0.0, 1.65);

  // When live audio is being recorded (u_audioActive == 1.0), dim light intensity smoothly
  // during silence and illuminate as soon as voice/sound is detected; stay full brightness when not recording.
  float rawLevel = max(rms, max(mid * 0.85, max(bass * 0.55, high * 0.45)));
  float voicePresence = smoothstep(0.035, 0.22, rawLevel);
  float lightLevel = mix(1.0, mix(0.24, 1.08, voicePresence), u_audioActive);

  vec3 bgDeep, bgSoft, cPrimary, cSecondary, cHighlight;
  getVoicePalette(u_palette, bgDeep, bgSoft, cPrimary, cSecondary, cHighlight);

  // Calm studio backdrop that dims subtly in quiet standby and warms while speaking
  float rUv = length(uv);
  vec3 bg = mix(mix(bgDeep, bgSoft, 0.35 + 0.65 * lightLevel), bgDeep, smoothstep(0.0, 0.85, rUv));
  bg += mix(cPrimary, cSecondary, 0.45) * exp(-4.2 * rUv * rUv) * (0.08 + 0.22 * speech) * u_glow * lightLevel;

  // Gentle concentric voice waveform & vocal-spectrum rings around the orb
  float ang = abs(atan(uv.y, uv.x)) / PI;
  float wave = (texture(u_audioTex, vec2(clamp(ang, 0.01, 0.99), 0.75)).r - 0.5) * 2.0;
  float vocalFft = texture(u_audioTex, vec2(clamp(0.02 + 0.34 * ang, 0.01, 0.99), 0.25)).r;

  float innerRingR = 0.32 + 0.010 * sin(u_time * 1.4) + 0.042 * speech + 0.038 * wave * audioOn;
  float outerRingR = 0.38 + 0.015 * cos(u_time * 1.1) + 0.075 * speech + 0.045 * vocalFft * audioOn;

  float innerRing = exp(-120.0 * abs(rUv - innerRingR));
  float outerRing = exp(-58.0 * abs(rUv - outerRingR));

  vec3 ringAura = mix(cSecondary, cHighlight, 0.45) * innerRing * (0.14 + 0.55 * speech + 0.35 * abs(wave) * audioOn);
  ringAura += mix(cPrimary, cSecondary, 0.65) * outerRing * (0.06 + 0.32 * speech + 0.25 * vocalFft * audioOn);
  vec3 col = bg + ringAura * u_glow * lightLevel;

  // Orbit camera focused on the floating liquid voice orb
  float yaw = u_angles.x;
  float pitch = u_angles.y;
  float dist = max(2.2, u_distance - 0.10 * speech);
  vec3 ro = dist * vec3(
    cos(pitch) * sin(yaw),
    sin(pitch),
    cos(pitch) * cos(yaw)
  );

  vec3 cw = normalize(-ro);
  vec3 cu = normalize(cross(cw, vec3(0.0, 1.0, 0.0)));
  vec3 cv = cross(cu, cw);
  vec3 rd = normalize(uv.x * cu + uv.y * cv + 1.95 * cw);

  vec2 bounds = intersectSphere(ro, rd, 1.85);
  if (bounds.y > 0.0) {
    float t = max(0.0, bounds.x);
    float tMax = bounds.y;
    bool hit = false;
    float minDist = 1e6;

    for (int i = 0; i < 64; i++) {
      vec3 p = ro + rd * t;
      float d = orbSDF(p, u_time, speech, audioOn);
      minDist = min(minDist, d);
      if (d < 0.0012) {
        hit = true;
        break;
      }
      t += d * 0.72;
      if (t > tMax) break;
    }

    if (hit) {
      vec3 p = ro + rd * t;
      vec3 n = calcOrbNormal(p, u_time, speech, audioOn);
      vec3 v = -rd;

      // Internal silky aurora ribbons flowing smoothly inside the glass orb
      float flow1 = liquidField(p * 1.45 + n * 0.35, u_time * 0.85, speech);
      float flow2 = liquidField(p * 2.2 - n * 0.45, u_time * 1.15 + 1.7, speech);
      float blend = smoothstep(-0.55, 0.65, flow1 * 0.7 + flow2 * 0.3 + n.y * 0.25);

      vec3 innerCol = mix(cPrimary, cSecondary, blend);
      // Subtle iridescent opal shift for Pearl palette or expressive speech highs
      vec3 iridescence = 0.5 + 0.5 * cos(6.28318 * (vec3(0.0, 0.33, 0.67) + 0.45 * dot(n, v) + 0.25 * flow2));
      float iriMix = (u_palette == 3 ? 0.32 : 0.10) + 0.14 * high * audioOn;
      innerCol = mix(innerCol, iridescence, clamp(iriMix, 0.0, 0.55));

      // Soft studio key + fill + backlit subsurface translucency
      vec3 keyDir  = normalize(vec3(0.55, 0.72, 0.65));
      vec3 fillDir = normalize(vec3(-0.65, -0.25, 0.50));
      float diffKey = max(dot(n, keyDir), 0.0);
      float diffFill = max(dot(n, fillDir), 0.0);
      float ndv = max(dot(n, v), 0.0);
      float fresnel = pow(1.0 - ndv, 3.0);

      // Subsurface core glow blooms gently with voice amplitude
      float coreGlow = pow(ndv, 1.45) * (0.42 + 0.48 * speech) * u_glow;
      vec3 hKey = normalize(keyDir + v);
      float spec = pow(max(dot(n, hKey), 0.0), 64.0);

      vec3 orbCol = innerCol * (0.28 + 0.62 * diffKey + 0.28 * diffFill);
      orbCol += mix(innerCol, cHighlight, 0.45) * coreGlow;
      orbCol += mix(cSecondary, cHighlight, 0.6) * fresnel * (0.58 + 0.55 * speech) * u_glow;
      orbCol += cHighlight * spec * (0.72 + 0.35 * high * audioOn);
      orbCol *= lightLevel;

      // Gentle glass rim antialias into the studio aura
      float edgeSoft = smoothstep(0.0, 0.14, ndv);
      col = mix(col + mix(cPrimary, cSecondary, 0.5) * 0.18 * u_glow * lightLevel, orbCol, mix(0.65, 1.0, edgeSoft));
    } else {
      // Soft atmospheric bloom right outside the orb silhouette
      float halo = exp(-7.5 * max(minDist, 0.0));
      col += mix(cPrimary, cSecondary, 0.5) * halo * (0.16 + 0.30 * speech) * u_glow * lightLevel;
    }
  }

  // Smooth filmic tone map, gamma, and gentle studio vignette
  col = acesToneMap(col * 1.06);
  col = pow(col, vec3(1.0 / 2.2));
  col *= 1.0 - 0.14 * dot(uv, uv);

  fragColor = vec4(col, 1.0);
}
`;

const CAMERA_SAMPLING_GLSL = `vec2 coverCameraUV(vec2 uv, vec2 canvasRes, vec2 camRes) {
  float canvasAspect = canvasRes.x / max(canvasRes.y, 1.0);
  float camAspect = camRes.x / max(camRes.y, 1.0);
  vec2 scaled = uv - 0.5;
  if (canvasAspect > camAspect) {
    scaled.y *= camAspect / canvasAspect;
  } else {
    scaled.x *= canvasAspect / camAspect;
  }
  return scaled + 0.5;
}

// Extreme resolution-adaptive privacy blur: combines deep mipmap downsampling (~14px
// effective width) with a 2-ring wide-radius Gaussian disc (~25-30% of the frame) so
// camera pixels become an unrecognizable smooth ambient color field.
vec3 sampleBlurredCamera(vec2 uv, vec2 camRes, float blurAmount) {
  float maxDim = max(camRes.x, camRes.y);
  float lod = clamp(log2(max(maxDim, 1.0) / 14.0), 3.0, 8.0) * blurAmount;
  float aspect = camRes.x / max(camRes.y, 1.0);
  vec2 aspectScale = vec2(1.0 / max(aspect, 0.5), 1.0);

  vec3 accum = textureLod(u_cameraTex, clamp(uv, 0.0, 1.0), lod).rgb * 0.16;
  float totalW = 0.16;

  float r1 = 0.055 * blurAmount;
  float r2 = 0.115 * blurAmount;

  for (int i = 0; i < 8; i++) {
    float a1 = float(i) * 0.78539816;
    vec2 o1 = vec2(cos(a1), sin(a1)) * r1 * aspectScale;
    accum += textureLod(u_cameraTex, clamp(uv + o1, 0.01, 0.99), lod).rgb * 0.07;
    totalW += 0.07;

    float a2 = a1 + 0.39269908;
    vec2 o2 = vec2(cos(a2), sin(a2)) * r2 * aspectScale;
    accum += textureLod(u_cameraTex, clamp(uv + o2, 0.01, 0.99), lod).rgb * 0.035;
    totalW += 0.035;
  }

  return accum / totalW;
}`;

/**
 * Fragment Shader: Pre-Normalized Camera Input Prep (aspect-cropped, mirrored, and privacy-blurred).
 * @type {string}
 */
const CAMERA_PREP_FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform vec2      u_resolution;
uniform vec2      u_cameraResolution;
uniform sampler2D u_cameraTex;
uniform float     u_cameraMirror;
uniform float     u_cameraBlur;

out vec4 fragColor;

${CAMERA_SAMPLING_GLSL}

void main() {
  vec2 uv = gl_FragCoord.xy / max(u_resolution, vec2(1.0));
  vec2 camUv = coverCameraUV(uv, u_resolution, u_cameraResolution);
  if (u_cameraMirror > 0.5) {
    camUv.x = 1.0 - camUv.x;
  }
  camUv.y = 1.0 - camUv.y;
  vec3 camCol = u_cameraBlur > 0.001
    ? sampleBlurredCamera(camUv, u_cameraResolution, clamp(u_cameraBlur, 0.0, 1.0))
    : texture(u_cameraTex, clamp(camUv, 0.0, 1.0)).rgb;

  fragColor = vec4(camCol, 1.0);
}
`;

/**
 * Fragment Shader: Camera Layer Compositor (applies active shader over optional camera feed).
 * @type {string}
 */
const COMPOSITE_FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform vec2      u_resolution;
uniform vec2      u_cameraResolution;
uniform sampler2D u_cameraTex;
uniform sampler2D u_shaderTex;
uniform float     u_cameraOpacity;
uniform int       u_cameraBlend;
uniform float     u_cameraMirror;
uniform float     u_cameraBlur;

out vec4 fragColor;

${CAMERA_SAMPLING_GLSL}

float luma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

vec3 blendOverlay(vec3 base, vec3 top) {
  return mix(
    2.0 * base * top,
    1.0 - 2.0 * (1.0 - base) * (1.0 - top),
    step(0.5, base)
  );
}

void main() {
  vec2 uv = gl_FragCoord.xy / max(u_resolution, vec2(1.0));
  vec3 shaderCol = texture(u_shaderTex, uv).rgb;

  // Aspect-ratio-preserving cover crop for camera video with optional selfie mirror & Y-flip
  vec2 camUv = coverCameraUV(uv, u_resolution, u_cameraResolution);
  if (u_cameraMirror > 0.5) {
    camUv.x = 1.0 - camUv.x;
  }
  camUv.y = 1.0 - camUv.y;
  vec3 camCol = u_cameraBlur > 0.001
    ? sampleBlurredCamera(camUv, u_cameraResolution, clamp(u_cameraBlur, 0.0, 1.0))
    : texture(u_cameraTex, clamp(camUv, 0.0, 1.0)).rgb;

  float opacity = clamp(u_cameraOpacity, 0.0, 1.0);
  vec3 outCol;

  if (u_cameraBlend == 0) {
    // Screen: dark shader voids become transparent, bright visuals glow over camera
    vec3 screened = 1.0 - (1.0 - camCol) * (1.0 - shaderCol);
    outCol = mix(camCol, screened, opacity);
  } else if (u_cameraBlend == 1) {
    // Additive: luminous holographic projection on top of camera
    outCol = clamp(camCol + shaderCol * opacity, 0.0, 1.0);
  } else if (u_cameraBlend == 2) {
    // Luma Key: smoothly keys out dark shader backdrop while keeping bright subjects opaque
    float mask = smoothstep(0.06, 0.34, luma(shaderCol));
    outCol = mix(camCol, shaderCol, mask * opacity);
  } else if (u_cameraBlend == 3) {
    // Normal: direct alpha blend over camera
    outCol = mix(camCol, shaderCol, opacity);
  } else {
    // Overlay: vivid high-contrast blend combining camera lighting and shader color
    vec3 overlaid = blendOverlay(camCol, shaderCol);
    outCol = mix(camCol, overlaid, opacity);
  }

  fragColor = vec4(outCol, 1.0);
}
`;

/**
 * Starter fallback fragment shader for Custom AI mode (iridescent crystalline prism).
 * @type {string}
 */
const DEFAULT_CUSTOM_FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform vec2      u_resolution;
uniform float     u_time;
uniform vec2      u_angles;
uniform float     u_distance;
uniform vec4      u_audio;
uniform float     u_beatPulse;
uniform float     u_audioActive;
uniform float     u_audioReact;
uniform sampler2D u_audioTex;

out vec4 fragColor;

const float PI = 3.14159265;

mat2 rot2(float a) {
  float s = sin(a);
  float c = cos(a);
  return mat2(c, -s, s, c);
}

float sdOctahedron(vec3 p, float s) {
  p = abs(p);
  float m = p.x + p.y + p.z - s;
  vec3 q;
  if (3.0 * p.x < m) q = p.xyz;
  else if (3.0 * p.y < m) q = p.yzx;
  else if (3.0 * p.z < m) q = p.zxy;
  else return m * 0.57735027;
  float k = clamp(0.5 * (q.z - q.y + s), 0.0, s);
  return length(vec3(q.x, q.y - s + k, q.z - k));
}

float mapCrystal(vec3 p, float t, float audioOn, float pulse) {
  vec3 q = p;
  q.xz *= rot2(t * 0.45);
  q.xy *= rot2(sin(t * 0.35) * 0.35);
  float size = 0.88 + 0.14 * pulse * audioOn;
  float core = sdOctahedron(q, size) - 0.04;
  float torus = length(vec2(length(p.xz) - (1.28 + 0.12 * pulse * audioOn), p.y)) - 0.032;
  return min(core, torus);
}

vec3 calcNormal(vec3 p, float t, float audioOn, float pulse) {
  const vec2 e = vec2(0.002, -0.002);
  return normalize(
    e.xyy * mapCrystal(p + e.xyy, t, audioOn, pulse) +
    e.yyx * mapCrystal(p + e.yyx, t, audioOn, pulse) +
    e.yxy * mapCrystal(p + e.yxy, t, audioOn, pulse) +
    e.xxx * mapCrystal(p + e.xxx, t, audioOn, pulse)
  );
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / max(u_resolution.y, 1.0);
  float audioOn = u_audioActive * u_audioReact;
  float bass = u_audio.x;
  float mid = u_audio.y;
  float high = u_audio.z;
  float pulse = clamp(max(bass, u_beatPulse) * 0.7 + mid * 0.4, 0.0, 1.5);

  float ang = abs(atan(uv.y, uv.x)) / PI;
  float fft = texture(u_audioTex, vec2(clamp(ang, 0.01, 0.99), 0.25)).r;
  float wave = (texture(u_audioTex, vec2(clamp(ang, 0.01, 0.99), 0.75)).r - 0.5) * 2.0;

  float rUv = length(uv);
  vec3 col = mix(vec3(0.03, 0.05, 0.11), vec3(0.01, 0.015, 0.03), smoothstep(0.0, 0.9, rUv));
  float haloR = 0.36 + 0.06 * pulse * audioOn + 0.03 * wave * audioOn;
  float halo = exp(-48.0 * abs(rUv - haloR));
  col += vec3(0.18, 0.72, 1.0) * halo * (0.25 + 0.75 * fft * audioOn);

  float dist = max(2.2, u_distance);
  float yaw = u_angles.x;
  float pitch = u_angles.y;
  vec3 ro = dist * vec3(cos(pitch) * sin(yaw), sin(pitch), cos(pitch) * cos(yaw));
  vec3 cw = normalize(-ro);
  vec3 cu = normalize(cross(cw, vec3(0.0, 1.0, 0.0)));
  vec3 cv = cross(cu, cw);
  vec3 rd = normalize(uv.x * cu + uv.y * cv + 1.85 * cw);

  float t = 0.0;
  bool hit = false;
  float minDist = 1e6;
  for (int i = 0; i < 64; i++) {
    vec3 p = ro + rd * t;
    float d = mapCrystal(p, u_time, audioOn, pulse);
    minDist = min(minDist, d);
    if (d < 0.0015) {
      hit = true;
      break;
    }
    if (t > 12.0) break;
    t += d * 0.85;
  }

  if (hit) {
    vec3 p = ro + rd * t;
    vec3 n = calcNormal(p, u_time, audioOn, pulse);
    vec3 v = -rd;
    vec3 key = normalize(vec3(0.6, 0.8, 0.5));
    float diff = max(dot(n, key), 0.0);
    float fresnel = pow(1.0 - max(dot(n, v), 0.0), 3.0);
    vec3 iri = 0.5 + 0.5 * cos(6.28318 * (vec3(0.0, 0.33, 0.67) + 0.55 * dot(n, v) + 0.15 * u_time));
    col = iri * (0.28 + 0.65 * diff) + vec3(0.75, 0.94, 1.0) * fresnel * (0.65 + 0.5 * high * audioOn);
  } else {
    col += vec3(0.20, 0.65, 1.0) * exp(-6.0 * max(minDist, 0.0)) * (0.22 + 0.35 * pulse * audioOn);
  }

  col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
  fragColor = vec4(col, 1.0);
}
`;

  return { AVATAR_SHADER_IDS, DEFAULT_HORIZON_CAMERA, DEFAULT_CUSTOM_CAMERA, DEFAULT_SINGULARITY_CAMERA, DEFAULT_VOICE_CAMERA, AVATAR_SHADER_META, VERTEX_SHADER, HORIZON_FRAGMENT_SHADER, SINGULARITY_FRAGMENT_SHADER, VOICE_ORB_FRAGMENT_SHADER, CAMERA_PREP_FRAGMENT_SHADER, COMPOSITE_FRAGMENT_SHADER, DEFAULT_CUSTOM_FRAGMENT_SHADER };
  })();
  // --- src/shaders/custom-shader-validator.js ---
  const __mod_src_shaders_custom_shader_validator_js = (() => {
/**
 * Maximum allowed UTF-8 byte length for custom avatar fragment shaders.
 * @type {number}
 */
const MAX_CUSTOM_GLSL_BYTES = 24576;

/**
 * Maximum character length allowed for custom avatar prompt descriptions.
 * @type {number}
 */
const MAX_CUSTOM_PROMPT_LENGTH = 500;

/**
 * Maximum character length allowed for stored custom avatar titles.
 * @type {number}
 */
const MAX_CUSTOM_TITLE_LENGTH = 80;

/**
 * Uniform names permitted in custom WebGL2 GLSL ES 3.00 avatar shaders.
 * @type {readonly string[]}
 */
const CUSTOM_SHADER_UNIFORMS = Object.freeze([
  "u_resolution",
  "u_time",
  "u_angles",
  "u_distance",
  "u_audio",
  "u_beatPulse",
  "u_audioActive",
  "u_audioReact",
  "u_audioTex",
  "u_cameraTex",
  "u_cameraActive",
  "u_cameraResolution",
  "u_cameraBlur",
  "u_cameraMirror",
  "u_cameraOpacity",
]);

/**
 * Extracts GLSL source from raw LLM text or markdown code fences.
 *
 * @param {unknown} rawText
 * @returns {string}
 */
function extractGlslFromResponse(rawText) {
  if (typeof rawText !== "string") return "";
  const normalized = rawText.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
  if (!normalized) return "";

  const fenceRe = /```(?:glsl|frag|fragment|c)?[ \t]*\n([\s\S]*?)```/gi;
  /** @type {string[]} */
  const blocks = [];
  let match;
  while ((match = fenceRe.exec(normalized)) !== null) {
    const body = match[1].trim();
    if (body) blocks.push(body);
  }

  if (blocks.length > 0) {
    const withVersion = blocks.find((b) => /(?:^|\n)\s*#version\s+300\s+es\b/.test(b));
    if (withVersion) return withVersion;
    const withMain = blocks.find((b) => /\bvoid\s+main\s*\(/.test(b));
    if (withMain) return withMain;
    let largest = blocks[0];
    for (let i = 1; i < blocks.length; i++) {
      if (blocks[i].length > largest.length) largest = blocks[i];
    }
    return largest;
  }

  const versionIdx = normalized.search(/(?:^|\n)\s*#version\s+300\s+es\b/);
  if (versionIdx > 0) {
    return normalized.slice(versionIdx).trim();
  }

  return normalized;
}

/**
 * Strips GLSL comments while preserving line breaks.
 *
 * @param {string} source
 * @returns {{ ok: true, stripped: string } | { ok: false, error: string }}
 */
function stripGlslComments(source) {
  let out = "";
  let i = 0;
  const len = source.length;
  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < len && source[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      let closed = false;
      while (i < len) {
        if (source[i] === "*" && source[i + 1] === "/") {
          i += 2;
          closed = true;
          break;
        }
        if (source[i] === "\n") out += "\n";
        i++;
      }
      if (!closed) {
        return { ok: false, error: "Shader contains an unclosed block comment (/*)." };
      }
      continue;
    }
    out += ch;
    i++;
  }
  return { ok: true, stripped: out };
}

/**
 * Result returned by {@link validateCustomGlsl}.
 * @typedef {{ ok: true, glsl: string } | { ok: false, error: string }} CustomGlslValidationResult
 */

/**
 * Validates that candidate GLSL conforms to the WebGL2 GLSL ES 3.00 avatar contract.
 *
 * @param {unknown} rawSource
 * @returns {CustomGlslValidationResult}
 */
function validateCustomGlsl(rawSource) {
  const glsl = extractGlslFromResponse(rawSource).trim();
  if (!glsl) {
    return { ok: false, error: "Custom shader GLSL is empty." };
  }

  const byteLen = new TextEncoder().encode(glsl).length;
  if (byteLen > MAX_CUSTOM_GLSL_BYTES) {
    return {
      ok: false,
      error: `Custom shader exceeds the ${MAX_CUSTOM_GLSL_BYTES}-byte limit (${byteLen} bytes).`,
    };
  }

  if (!/^#version\s+300\s+es\b/.test(glsl)) {
    return { ok: false, error: "Shader must start with #version 300 es on the first line." };
  }

  const commentResult = stripGlslComments(glsl);
  if (!commentResult.ok) {
    return commentResult;
  }
  const stripped = commentResult.stripped;

  if (/(?:^|\n)\s*#\s*extension\b/i.test(stripped)) {
    return { ok: false, error: "Shader #extension directives are not permitted." };
  }
  if (/\bdiscard\s*;/.test(stripped)) {
    return {
      ok: false,
      error:
        "Shader discard; statements are not permitted; write opaque fragColor = vec4(..., 1.0) instead.",
    };
  }
  if (
    /\bwhile\s*\(/.test(stripped) || /\bdo\s*\{/.test(stripped) ||
    /\bfor\s*\(\s*;\s*;\s*\)/.test(stripped)
  ) {
    return { ok: false, error: "Unbounded loops (while, do-while, or for(;;)) are not permitted." };
  }
  if (!/\bprecision\s+(?:highp|mediump|lowp)\s+float\s*;/.test(stripped)) {
    return {
      ok: false,
      error: "Shader must declare float precision (e.g., precision highp float;).",
    };
  }
  if (!/\bvoid\s+main\s*\(\s*(?:void\s*)?\)\s*\{/.test(stripped)) {
    return { ok: false, error: "Shader must define void main()." };
  }
  if (!/\bout\s+(?:(?:highp|mediump|lowp)\s+)?vec4\s+fragColor\s*;/.test(stripped)) {
    return { ok: false, error: "Shader must declare output variable: out vec4 fragColor;" };
  }

  let braces = 0;
  let parens = 0;
  let brackets = 0;
  for (let i = 0; i < stripped.length; i++) {
    const ch = stripped[i];
    if (ch === "{") braces++;
    else if (ch === "}") {
      braces--;
      if (braces < 0) return { ok: false, error: "Unmatched closing brace '}' in GLSL." };
    } else if (ch === "(") parens++;
    else if (ch === ")") {
      parens--;
      if (parens < 0) return { ok: false, error: "Unmatched closing parenthesis ')' in GLSL." };
    } else if (ch === "[") brackets++;
    else if (ch === "]") {
      brackets--;
      if (brackets < 0) return { ok: false, error: "Unmatched closing bracket ']' in GLSL." };
    }
  }
  if (braces !== 0) return { ok: false, error: "Unbalanced curly braces '{ }' in GLSL." };
  if (parens !== 0) return { ok: false, error: "Unbalanced parentheses '( )' in GLSL." };
  if (brackets !== 0) return { ok: false, error: "Unbalanced square brackets '[ ]' in GLSL." };

  return { ok: true, glsl };
}

  return { MAX_CUSTOM_GLSL_BYTES, MAX_CUSTOM_PROMPT_LENGTH, MAX_CUSTOM_TITLE_LENGTH, CUSTOM_SHADER_UNIFORMS, extractGlslFromResponse, validateCustomGlsl };
  })();
  // --- src/avatar-settings.js ---
  const __mod_src_avatar_settings_js = (() => {
const { AVATAR_SHADER_IDS, AVATAR_SHADER_META } = __mod_src_shaders_avatar_shaders_js;
const { MAX_CUSTOM_PROMPT_LENGTH, MAX_CUSTOM_TITLE_LENGTH, validateCustomGlsl } = __mod_src_shaders_custom_shader_validator_js;

/**
 * Current portable avatar settings schema version.
 * @type {number}
 */
const AVATAR_SETTINGS_VERSION = 1;

/**
 * Supported outgoing avatar video resolutions.
 * @type {Readonly<Record<"720p" | "480p" | "360p", Readonly<{ width: number, height: number }>>>}
 */
const AVATAR_RESOLUTIONS = Object.freeze({
  "720p": Object.freeze({ width: 1280, height: 720 }),
  "480p": Object.freeze({ width: 854, height: 480 }),
  "360p": Object.freeze({ width: 640, height: 360 }),
});

/**
 * Supported outgoing microphone processing modes.
 * @type {readonly ["passthrough", "studio", "mute"]}
 */
const AVATAR_AUDIO_MODES = Object.freeze(["passthrough", "studio", "mute"]);

/**
 * Supported `getUserMedia` interception modes.
 * @type {readonly ["replace", "virtual-device"]}
 */
const AVATAR_INTERCEPT_MODES = Object.freeze(["replace", "virtual-device"]);

/**
 * Supported outgoing frame rates.
 * @type {readonly [24, 30, 60]}
 */
const AVATAR_FPS_OPTIONS = Object.freeze([24, 30, 60]);

/**
 * @typedef {"voice" | "singularity" | "horizon" | "custom"} AvatarShaderId
 * @typedef {"720p" | "480p" | "360p"} AvatarResolutionId
 * @typedef {"passthrough" | "studio" | "mute"} AvatarAudioMode
 * @typedef {"replace" | "virtual-device"} AvatarInterceptMode
 */

/**
 * @typedef {Object} CustomAvatarSettings
 * @property {string} prompt
 * @property {string} title
 * @property {number} updatedAt
 * @property {boolean} audioReactive
 * @property {boolean} cameraEnabled
 */

/**
 * @typedef {Object} VoiceOrbSettings
 * @property {number} fluid
 * @property {number} glow
 * @property {number} palette
 * @property {boolean} audioReactive
 * @property {boolean} cameraEnabled
 */

/**
 * @typedef {Object} SingularitySettings
 * @property {number} spin
 * @property {number} gravity
 * @property {number} palette
 * @property {boolean} audioReactive
 * @property {boolean} cameraEnabled
 */

/**
 * @typedef {Object} HorizonSettings
 * @property {number} speed
 * @property {number} peaks
 * @property {number} palette
 * @property {boolean} audioReactive
 * @property {boolean} cameraEnabled
 */

/**
 * @typedef {Object} AvatarCameraSettings
 * @property {boolean} enabled
 * @property {boolean} blur
 * @property {boolean} mirror
 * @property {number} blendMode
 * @property {number} opacity
 * @property {string} deviceId
 */

/**
 * @typedef {Object} AvatarAudioSettings
 * @property {boolean} reactive
 * @property {AvatarAudioMode} mode
 * @property {number} gain
 * @property {number} reactivity
 * @property {string} deviceId
 */

/**
 * @typedef {Object} AvatarSettings
 * @property {number} version
 * @property {boolean} enabled
 * @property {boolean} paused
 * @property {boolean} shortcutsEnabled
 * @property {AvatarInterceptMode} interceptMode
 * @property {AvatarShaderId} shader
 * @property {AvatarResolutionId} resolution
 * @property {number} fps
 * @property {boolean} reducedMotion
 * @property {VoiceOrbSettings} voice
 * @property {SingularitySettings} singularity
 * @property {HorizonSettings} horizon
 * @property {CustomAvatarSettings} custom
 * @property {AvatarCameraSettings} camera
 * @property {AvatarAudioSettings} audio
 */

/**
 * Default avatar configuration (Voice Orb active, privacy-safe camera off with blur on).
 * @type {Readonly<AvatarSettings>}
 */
const DEFAULT_AVATAR_SETTINGS = Object.freeze({
  version: AVATAR_SETTINGS_VERSION,
  enabled: true,
  paused: false,
  shortcutsEnabled: true,
  interceptMode: "replace",
  shader: "voice",
  resolution: "720p",
  fps: 30,
  reducedMotion: false,
  voice: Object.freeze({
    fluid: 1.0,
    glow: 1.0,
    palette: 0,
    audioReactive: true,
    cameraEnabled: true,
  }),
  singularity: Object.freeze({
    spin: 1.0,
    gravity: 1.0,
    palette: 0,
    audioReactive: true,
    cameraEnabled: true,
  }),
  horizon: Object.freeze({
    speed: 1.0,
    peaks: 1.0,
    palette: 0,
    audioReactive: true,
    cameraEnabled: true,
  }),
  custom: Object.freeze({
    prompt: "",
    title: "",
    updatedAt: 0,
    audioReactive: true,
    cameraEnabled: true,
  }),
  camera: Object.freeze({
    enabled: false,
    blur: true,
    mirror: true,
    blendMode: 0,
    opacity: 0.8,
    deviceId: "",
  }),
  audio: Object.freeze({
    reactive: true,
    mode: "passthrough",
    gain: 1.2,
    reactivity: 1.0,
    deviceId: "",
  }),
});

/**
 * Clamps a numeric value to `[min, max]`, returning `fallback` when non-finite.
 *
 * @param {unknown} value
 * @param {number} min
 * @param {number} max
 * @param {number} fallback
 * @returns {number}
 */
function clampNumber(value, min, max, fallback) {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return num < min ? min : num > max ? max : num;
}

/**
 * Clamps an integer value to `[min, max]`, returning `fallback` when non-finite.
 *
 * @param {unknown} value
 * @param {number} min
 * @param {number} max
 * @param {number} fallback
 * @returns {number}
 */
function clampInt(value, min, max, fallback) {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  const i = Math.trunc(num);
  return i < min ? min : i > max ? max : i;
}

/**
 * Normalizes and validates an arbitrary partial or untrusted settings object into
 * a complete, clamped {@link AvatarSettings} object.
 *
 * @param {unknown} raw - Untrusted settings object.
 * @returns {AvatarSettings} Sanitized settings snapshot.
 */
function sanitizeAvatarSettings(raw) {
  const src = raw && typeof raw === "object" ? /** @type {Record<string, any>} */ (raw) : {};
  const d = DEFAULT_AVATAR_SETTINGS;
  const vMeta = AVATAR_SHADER_META.voice.params;
  const sMeta = AVATAR_SHADER_META.singularity.params;
  const hMeta = AVATAR_SHADER_META.horizon.params;

  const rawVoice = src.voice && typeof src.voice === "object" ? src.voice : {};
  const rawSing = src.singularity && typeof src.singularity === "object" ? src.singularity : {};
  const rawHorizon = src.horizon && typeof src.horizon === "object" ? src.horizon : {};
  const rawCustom = src.custom && typeof src.custom === "object" ? src.custom : {};
  const rawCam = src.camera && typeof src.camera === "object" ? src.camera : {};
  const rawAud = src.audio && typeof src.audio === "object" ? src.audio : {};

  /** @type {AvatarShaderId} */
  const shader = AVATAR_SHADER_IDS.includes(src.shader) ? src.shader : d.shader;

  /** @type {AvatarResolutionId} */
  const resolution = Object.hasOwn(AVATAR_RESOLUTIONS, src.resolution)
    ? src.resolution
    : d.resolution;

  /** @type {AvatarInterceptMode} */
  const interceptMode = AVATAR_INTERCEPT_MODES.includes(src.interceptMode)
    ? src.interceptMode
    : d.interceptMode;

  /** @type {AvatarAudioMode} */
  const audioMode = AVATAR_AUDIO_MODES.includes(rawAud.mode) ? rawAud.mode : d.audio.mode;

  const requestedFps = clampInt(src.fps, 15, 60, d.fps);
  const fps = AVATAR_FPS_OPTIONS.includes(/** @type {24 | 30 | 60} */ (requestedFps))
    ? requestedFps
    : d.fps;

  return {
    version: AVATAR_SETTINGS_VERSION,
    enabled: typeof src.enabled === "boolean" ? src.enabled : d.enabled,
    paused: typeof src.paused === "boolean" ? src.paused : d.paused,
    shortcutsEnabled: typeof src.shortcutsEnabled === "boolean"
      ? src.shortcutsEnabled
      : d.shortcutsEnabled,
    interceptMode,
    shader,
    resolution,
    fps,
    reducedMotion: typeof src.reducedMotion === "boolean" ? src.reducedMotion : d.reducedMotion,
    voice: {
      fluid: clampNumber(rawVoice.fluid, vMeta.fluid.min, vMeta.fluid.max, d.voice.fluid),
      glow: clampNumber(rawVoice.glow, vMeta.glow.min, vMeta.glow.max, d.voice.glow),
      palette: clampInt(rawVoice.palette, vMeta.palette.min, vMeta.palette.max, d.voice.palette),
      audioReactive: typeof rawVoice.audioReactive === "boolean"
        ? rawVoice.audioReactive
        : d.voice.audioReactive,
      cameraEnabled: typeof rawVoice.cameraEnabled === "boolean"
        ? rawVoice.cameraEnabled
        : d.voice.cameraEnabled,
    },
    singularity: {
      spin: clampNumber(rawSing.spin, sMeta.spin.min, sMeta.spin.max, d.singularity.spin),
      gravity: clampNumber(
        rawSing.gravity,
        sMeta.gravity.min,
        sMeta.gravity.max,
        d.singularity.gravity,
      ),
      palette: clampInt(
        rawSing.palette,
        sMeta.palette.min,
        sMeta.palette.max,
        d.singularity.palette,
      ),
      audioReactive: typeof rawSing.audioReactive === "boolean"
        ? rawSing.audioReactive
        : d.singularity.audioReactive,
      cameraEnabled: typeof rawSing.cameraEnabled === "boolean"
        ? rawSing.cameraEnabled
        : d.singularity.cameraEnabled,
    },
    horizon: {
      speed: clampNumber(rawHorizon.speed, hMeta.speed.min, hMeta.speed.max, d.horizon.speed),
      peaks: clampNumber(rawHorizon.peaks, hMeta.peaks.min, hMeta.peaks.max, d.horizon.peaks),
      palette: clampInt(
        rawHorizon.palette,
        hMeta.palette.min,
        hMeta.palette.max,
        d.horizon.palette,
      ),
      audioReactive: typeof rawHorizon.audioReactive === "boolean"
        ? rawHorizon.audioReactive
        : d.horizon.audioReactive,
      cameraEnabled: typeof rawHorizon.cameraEnabled === "boolean"
        ? rawHorizon.cameraEnabled
        : d.horizon.cameraEnabled,
    },
    custom: {
      prompt: typeof rawCustom.prompt === "string"
        ? rawCustom.prompt.trim().slice(0, MAX_CUSTOM_PROMPT_LENGTH)
        : d.custom.prompt,
      title: typeof rawCustom.title === "string"
        ? rawCustom.title.trim().slice(0, MAX_CUSTOM_TITLE_LENGTH)
        : d.custom.title,
      updatedAt: typeof rawCustom.updatedAt === "number" && Number.isFinite(rawCustom.updatedAt) &&
          rawCustom.updatedAt >= 0
        ? Math.trunc(rawCustom.updatedAt)
        : d.custom.updatedAt,
      audioReactive: typeof rawCustom.audioReactive === "boolean"
        ? rawCustom.audioReactive
        : d.custom.audioReactive,
      cameraEnabled: typeof rawCustom.cameraEnabled === "boolean"
        ? rawCustom.cameraEnabled
        : d.custom.cameraEnabled,
    },
    camera: {
      enabled: typeof rawCam.enabled === "boolean" ? rawCam.enabled : d.camera.enabled,
      blur: typeof rawCam.blur === "boolean" ? rawCam.blur : d.camera.blur,
      mirror: typeof rawCam.mirror === "boolean" ? rawCam.mirror : d.camera.mirror,
      blendMode: clampInt(rawCam.blendMode, 0, 4, d.camera.blendMode),
      opacity: clampNumber(rawCam.opacity, 0, 1, d.camera.opacity),
      deviceId: typeof rawCam.deviceId === "string" ? rawCam.deviceId.trim() : d.camera.deviceId,
    },
    audio: {
      reactive: typeof rawAud.reactive === "boolean" ? rawAud.reactive : d.audio.reactive,
      mode: audioMode,
      gain: clampNumber(rawAud.gain, 0.2, 3.0, d.audio.gain),
      reactivity: clampNumber(rawAud.reactivity, 0.0, 2.0, d.audio.reactivity),
      deviceId: typeof rawAud.deviceId === "string" ? rawAud.deviceId.trim() : d.audio.deviceId,
    },
  };
}

/**
 * Deeply merges a partial patch into a base {@link AvatarSettings} object and
 * returns a newly sanitized {@link AvatarSettings} instance.
 *
 * @param {unknown} base - Existing settings object.
 * @param {unknown} patch - Partial update object (may contain nested `voice`, `singularity`, `camera`, `audio`).
 * @returns {AvatarSettings} Merged and sanitized settings.
 */
function mergeAvatarSettings(base, patch) {
  const safeBase = sanitizeAvatarSettings(base);
  if (!patch || typeof patch !== "object") {
    return safeBase;
  }
  const p = /** @type {Record<string, any>} */ (patch);
  return sanitizeAvatarSettings({
    ...safeBase,
    ...p,
    voice: {
      ...safeBase.voice,
      ...(p.voice && typeof p.voice === "object" ? p.voice : {}),
    },
    singularity: {
      ...safeBase.singularity,
      ...(p.singularity && typeof p.singularity === "object" ? p.singularity : {}),
    },
    horizon: {
      ...safeBase.horizon,
      ...(p.horizon && typeof p.horizon === "object" ? p.horizon : {}),
    },
    custom: {
      ...safeBase.custom,
      ...(p.custom && typeof p.custom === "object" ? p.custom : {}),
    },
    camera: {
      ...safeBase.camera,
      ...(p.camera && typeof p.camera === "object" ? p.camera : {}),
    },
    audio: {
      ...safeBase.audio,
      ...(p.audio && typeof p.audio === "object" ? p.audio : {}),
    },
  });
}

/**
 * Resolves pixel dimensions (`{ width, height }`) for a resolution preset.
 *
 * @param {unknown} resolution - Resolution identifier (`"720p"`, `"480p"`, or `"360p"`).
 * @returns {{ width: number, height: number }} Resolved pixel dimensions.
 */
function resolveAvatarDimensions(resolution) {
  const key = typeof resolution === "string" && Object.hasOwn(AVATAR_RESOLUTIONS, resolution)
    ? /** @type {AvatarResolutionId} */ (resolution)
    : DEFAULT_AVATAR_SETTINGS.resolution;
  const dims = AVATAR_RESOLUTIONS[key];
  return { width: dims.width, height: dims.height };
}

/**
 * Serializes sanitized avatar settings to formatted JSON for portable export.
 * Never includes LLM API credentials.
 *
 * @param {unknown} settings - Avatar settings to serialize.
 * @param {{ customGlsl?: string }} [options={}]
 * @returns {string} Pretty-printed JSON string.
 */
function serializeAvatarSettings(settings, options = {}) {
  /** @type {Record<string, unknown>} */
  const payload = { ...sanitizeAvatarSettings(settings) };
  if (typeof options?.customGlsl === "string" && options.customGlsl.trim().length > 0) {
    const check = validateCustomGlsl(options.customGlsl);
    if (check.ok) {
      payload.customGlsl = check.glsl;
    }
  }
  return JSON.stringify(payload, null, 2);
}

/**
 * Parses and validates an exported JSON avatar settings string.
 *
 * @param {string} jsonText - JSON profile text.
 * @returns {{ ok: true, settings: AvatarSettings, customGlsl?: string } | { ok: false, error: string }}
 */
function parseAvatarSettings(jsonText) {
  if (typeof jsonText !== "string" || jsonText.trim().length === 0) {
    return { ok: false, error: "Profile JSON is empty." };
  }
  try {
    const parsed = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, error: "Profile JSON must be an object." };
    }
    /** @type {string | undefined} */
    let customGlsl;
    if (Object.hasOwn(parsed, "customGlsl") && parsed.customGlsl !== undefined) {
      const check = validateCustomGlsl(parsed.customGlsl);
      if (!check.ok) {
        return { ok: false, error: `Invalid custom GLSL in profile: ${check.error}` };
      }
      customGlsl = check.glsl;
    }
    const settings = sanitizeAvatarSettings(parsed);
    return customGlsl !== undefined ? { ok: true, settings, customGlsl } : { ok: true, settings };
  } catch (err) {
    const msg = err && typeof err === "object" && "message" in err
      ? String(err.message)
      : "Invalid JSON";
    return { ok: false, error: `Invalid profile JSON: ${msg}` };
  }
}

  return { AVATAR_SETTINGS_VERSION, AVATAR_RESOLUTIONS, AVATAR_AUDIO_MODES, AVATAR_INTERCEPT_MODES, AVATAR_FPS_OPTIONS, DEFAULT_AVATAR_SETTINGS, sanitizeAvatarSettings, mergeAvatarSettings, resolveAvatarDimensions, serializeAvatarSettings, parseAvatarSettings };
  })();
  // --- src/avatar-audio-pipeline.js ---
  const __mod_src_avatar_audio_pipeline_js = (() => {
const { ANALYSER_CONFIG } = __mod_src_audio_analysis_js;
const { AVATAR_AUDIO_MODES } = __mod_src_avatar_settings_js;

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
function createAvatarAudioPipeline(inputStream, options = {}) {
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

  return { createAvatarAudioPipeline };
  })();
  // --- src/avatar-engine.js ---
  const __mod_src_avatar_engine_js = (() => {
const { AUDIO_TEX_WIDTH, createAudioAnalyzer, packAudioTextureData } = __mod_src_audio_analysis_js;
const { computeFrameAudioUniforms, initAudioTexture, uploadAudioTexture } = __mod_src_audio_gpu_js;
const { clearCameraTexture, computeFrameCameraUniforms, createShaderLayerTarget, ensureCameraTextureMipmaps, initCameraTexture, resizeShaderLayerTarget, uploadCameraTexture } = __mod_src_camera_gpu_js;
const { CAMERA_PREP_FRAGMENT_SHADER, COMPOSITE_FRAGMENT_SHADER, DEFAULT_CUSTOM_CAMERA, DEFAULT_CUSTOM_FRAGMENT_SHADER, DEFAULT_HORIZON_CAMERA, DEFAULT_SINGULARITY_CAMERA, DEFAULT_VOICE_CAMERA, HORIZON_FRAGMENT_SHADER, SINGULARITY_FRAGMENT_SHADER, VERTEX_SHADER, VOICE_ORB_FRAGMENT_SHADER } = __mod_src_shaders_avatar_shaders_js;
const { validateCustomGlsl } = __mod_src_shaders_custom_shader_validator_js;
const { DEFAULT_AVATAR_SETTINGS, mergeAvatarSettings, resolveAvatarDimensions, sanitizeAvatarSettings } = __mod_src_avatar_settings_js;

/**
 * @typedef {import("./avatar-settings.js").AvatarSettings} AvatarSettings
 * @typedef {import("./avatar-audio-pipeline.js").AvatarAudioSamples} AvatarAudioSamples
 */

/**
 * Configuration options for {@link createAvatarEngine}.
 * @typedef {Object} AvatarEngineOptions
 * @property {Partial<AvatarSettings>} [initialSettings] - Initial avatar settings.
 * @property {(() => AvatarAudioSamples | null) | null} [audioReader=null] - Optional live audio reader callback.
 * @property {HTMLVideoElement | null} [cameraVideo=null] - Optional `<video>` source for camera background layering.
 * @property {Document | null} [doc] - Optional `Document` reference for `visibilitychange` detection.
 * @property {boolean} [autoSizeCanvas=true] - Whether to resize `canvas.width`/`canvas.height` from `settings.resolution`.
 * @property {string | null} [initialCustomShader=null] - Optional custom GLSL ES 3.00 fragment shader.
 * @property {((reason: string) => void) | null} [onContextLost=null] - Optional WebGL context-lost fallback callback.
 */

/**
 * Public API returned by {@link createAvatarEngine}.
 * @typedef {Object} AvatarEngine
 * @property {(next: unknown) => AvatarSettings} setSettings
 * @property {() => AvatarSettings} getSettings
 * @property {(glslSource: string) => { ok: boolean, error: string | null }} setCustomShader
 * @property {() => string} getCustomShader
 * @property {(reader: (() => AvatarAudioSamples | null) | null) => void} setAudioReader
 * @property {(video: any | null) => void} setCameraVideo
 * @property {(width: number, height: number) => void} setSize
 * @property {(dx: number, dy: number) => void} orbitBy
 * @property {(factor: number) => void} zoomBy
 * @property {(active: boolean) => void} setDragging
 * @property {(allShaders?: boolean) => void} resetCamera
 * @property {(now?: number) => void} renderFrame
 * @property {() => void} start
 * @property {() => void} stop
 * @property {(fps?: number) => MediaStream} captureStream
 * @property {() => { running: boolean, fps: number, framesRendered: number, shader: string, width: number, height: number, beatPulse: number }} getStats
 * @property {() => void} dispose
 */

/**
 * Compiles a WebGL2 vertex or fragment shader and throws a descriptive error on failure.
 *
 * @param {WebGL2RenderingContext} gl
 * @param {number} type
 * @param {string} source
 * @returns {WebGLShader}
 */
function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Failed to allocate WebGLShader.");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || "Shader compilation failed";
    gl.deleteShader(shader);
    throw new Error(log);
  }
  return shader;
}

/**
 * Links a WebGL2 shader program from vertex and fragment GLSL sources.
 *
 * @param {WebGL2RenderingContext} gl
 * @param {string} vsSource
 * @param {string} fsSource
 * @returns {WebGLProgram}
 */
function createProgram(gl, vsSource, fsSource) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSource);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSource);
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error("Failed to allocate WebGLProgram.");
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) || "Program link failed";
    gl.deleteProgram(program);
    throw new Error(log);
  }
  return program;
}

/**
 * Creates a reusable WebGL2 avatar engine rendering **Voice Orb** or
 * **Singularity** with optional audio reactivity and privacy-blurred camera
 * layering.
 *
 * @param {HTMLCanvasElement} canvas - Target `<canvas>` element.
 * @param {AvatarEngineOptions} [options={}]
 * @returns {AvatarEngine}
 */
function createAvatarEngine(canvas, options = {}) {
  const gl = canvas.getContext("webgl2", {
    antialias: false,
    alpha: false,
    powerPreference: "high-performance",
  });
  if (!gl) {
    throw new Error("WebGL2 is not supported in this browser.");
  }

  const doc = options.doc !== undefined
    ? options.doc
    : (typeof document !== "undefined" ? document : null);
  const autoSizeCanvas = options.autoSizeCanvas !== false;

  let settings = sanitizeAvatarSettings(options.initialSettings ?? DEFAULT_AVATAR_SETTINGS);
  let audioReader = options.audioReader ?? null;
  let cameraVideo = options.cameraVideo ?? null;

  if (autoSizeCanvas) {
    const dims = resolveAvatarDimensions(settings.resolution);
    canvas.width = dims.width;
    canvas.height = dims.height;
  }

  const programs = {
    voice: createProgram(gl, VERTEX_SHADER, VOICE_ORB_FRAGMENT_SHADER),
    singularity: createProgram(gl, VERTEX_SHADER, SINGULARITY_FRAGMENT_SHADER),
    horizon: createProgram(gl, VERTEX_SHADER, HORIZON_FRAGMENT_SHADER),
    custom: createProgram(gl, VERTEX_SHADER, DEFAULT_CUSTOM_FRAGMENT_SHADER),
    cameraPrep: createProgram(gl, VERTEX_SHADER, CAMERA_PREP_FRAGMENT_SHADER),
    composite: createProgram(gl, VERTEX_SHADER, COMPOSITE_FRAGMENT_SHADER),
  };

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.viewport(0, 0, canvas.width, canvas.height);

  const audioTex = initAudioTexture(gl, AUDIO_TEX_WIDTH);
  const audioTexBuf = new Uint8Array(AUDIO_TEX_WIDTH * 2);
  const analyzer = createAudioAnalyzer();

  const cameraTex = initCameraTexture(gl);
  const shaderLayerTarget = createShaderLayerTarget(gl, canvas.width, canvas.height);
  const cameraInputTexUnit = gl.TEXTURE3 ?? (gl.TEXTURE2 + 1);
  const cameraInputTarget = createShaderLayerTarget(
    gl,
    canvas.width,
    canvas.height,
    cameraInputTexUnit,
  );

  const uVoice = {
    resolution: gl.getUniformLocation(programs.voice, "u_resolution"),
    time: gl.getUniformLocation(programs.voice, "u_time"),
    angles: gl.getUniformLocation(programs.voice, "u_angles"),
    distance: gl.getUniformLocation(programs.voice, "u_distance"),
    fluid: gl.getUniformLocation(programs.voice, "u_fluid"),
    glow: gl.getUniformLocation(programs.voice, "u_glow"),
    palette: gl.getUniformLocation(programs.voice, "u_palette"),
    audio: gl.getUniformLocation(programs.voice, "u_audio"),
    beatPulse: gl.getUniformLocation(programs.voice, "u_beatPulse"),
    audioActive: gl.getUniformLocation(programs.voice, "u_audioActive"),
    audioReact: gl.getUniformLocation(programs.voice, "u_audioReact"),
    audioTex: gl.getUniformLocation(programs.voice, "u_audioTex"),
  };

  const uSingularity = {
    resolution: gl.getUniformLocation(programs.singularity, "u_resolution"),
    time: gl.getUniformLocation(programs.singularity, "u_time"),
    angles: gl.getUniformLocation(programs.singularity, "u_angles"),
    distance: gl.getUniformLocation(programs.singularity, "u_distance"),
    spin: gl.getUniformLocation(programs.singularity, "u_spin"),
    gravity: gl.getUniformLocation(programs.singularity, "u_gravity"),
    palette: gl.getUniformLocation(programs.singularity, "u_palette"),
    audio: gl.getUniformLocation(programs.singularity, "u_audio"),
    beatPulse: gl.getUniformLocation(programs.singularity, "u_beatPulse"),
    audioActive: gl.getUniformLocation(programs.singularity, "u_audioActive"),
    audioReact: gl.getUniformLocation(programs.singularity, "u_audioReact"),
    audioTex: gl.getUniformLocation(programs.singularity, "u_audioTex"),
  };

  const uHorizon = {
    resolution: gl.getUniformLocation(programs.horizon, "u_resolution"),
    time: gl.getUniformLocation(programs.horizon, "u_time"),
    audio: gl.getUniformLocation(programs.horizon, "u_audio"),
    beatPulse: gl.getUniformLocation(programs.horizon, "u_beatPulse"),
    audioActive: gl.getUniformLocation(programs.horizon, "u_audioActive"),
    audioReact: gl.getUniformLocation(programs.horizon, "u_audioReact"),
    audioTex: gl.getUniformLocation(programs.horizon, "u_audioTex"),
    steer: gl.getUniformLocation(programs.horizon, "u_steer"),
    speed: gl.getUniformLocation(programs.horizon, "u_speed"),
    peaks: gl.getUniformLocation(programs.horizon, "u_peaks"),
    altitude: gl.getUniformLocation(programs.horizon, "u_altitude"),
    palette: gl.getUniformLocation(programs.horizon, "u_palette"),
  };

  const uCameraPrep = {
    resolution: gl.getUniformLocation(programs.cameraPrep, "u_resolution"),
    cameraResolution: gl.getUniformLocation(programs.cameraPrep, "u_cameraResolution"),
    cameraTex: gl.getUniformLocation(programs.cameraPrep, "u_cameraTex"),
    cameraMirror: gl.getUniformLocation(programs.cameraPrep, "u_cameraMirror"),
    cameraBlur: gl.getUniformLocation(programs.cameraPrep, "u_cameraBlur"),
  };

  const uComposite = {
    resolution: gl.getUniformLocation(programs.composite, "u_resolution"),
    cameraResolution: gl.getUniformLocation(programs.composite, "u_cameraResolution"),
    cameraTex: gl.getUniformLocation(programs.composite, "u_cameraTex"),
    shaderTex: gl.getUniformLocation(programs.composite, "u_shaderTex"),
    cameraOpacity: gl.getUniformLocation(programs.composite, "u_cameraOpacity"),
    cameraBlend: gl.getUniformLocation(programs.composite, "u_cameraBlend"),
    cameraMirror: gl.getUniformLocation(programs.composite, "u_cameraMirror"),
    cameraBlur: gl.getUniformLocation(programs.composite, "u_cameraBlur"),
  };

  function lookupCustomUniforms(prog) {
    return {
      resolution: gl.getUniformLocation(prog, "u_resolution"),
      time: gl.getUniformLocation(prog, "u_time"),
      angles: gl.getUniformLocation(prog, "u_angles"),
      distance: gl.getUniformLocation(prog, "u_distance"),
      audio: gl.getUniformLocation(prog, "u_audio"),
      beatPulse: gl.getUniformLocation(prog, "u_beatPulse"),
      audioActive: gl.getUniformLocation(prog, "u_audioActive"),
      audioReact: gl.getUniformLocation(prog, "u_audioReact"),
      audioTex: gl.getUniformLocation(prog, "u_audioTex"),
      cameraTex: gl.getUniformLocation(prog, "u_cameraTex"),
      cameraActive: gl.getUniformLocation(prog, "u_cameraActive"),
      cameraResolution: gl.getUniformLocation(prog, "u_cameraResolution"),
      cameraBlur: gl.getUniformLocation(prog, "u_cameraBlur"),
      cameraMirror: gl.getUniformLocation(prog, "u_cameraMirror"),
      cameraOpacity: gl.getUniformLocation(prog, "u_cameraOpacity"),
    };
  }

  let uCustom = lookupCustomUniforms(programs.custom);
  let activeCustomGlsl = DEFAULT_CUSTOM_FRAGMENT_SHADER;

  const voiceCam = { ...DEFAULT_VOICE_CAMERA };
  const voiceTarget = { ...DEFAULT_VOICE_CAMERA };
  const singCam = { ...DEFAULT_SINGULARITY_CAMERA };
  const singTarget = { ...DEFAULT_SINGULARITY_CAMERA };
  const horizonCam = { ...DEFAULT_HORIZON_CAMERA };
  const horizonTarget = { ...DEFAULT_HORIZON_CAMERA };
  const customCam = { ...DEFAULT_CUSTOM_CAMERA };
  const customTarget = { ...DEFAULT_CUSTOM_CAMERA };

  let disposed = false;
  let running = false;
  let rafId = 0;
  let intervalId = /** @type {ReturnType<typeof setInterval> | null} */ (null);
  let lastFrameNow = performance.now();
  let lastDrawNow = 0;
  let simTime = 0;
  let beatCount = 0;
  let lastBeatPulse = 0;
  let framesRendered = 0;
  let fpsWindowStart = performance.now();
  let fpsWindowFrames = 0;
  let measuredFps = 0;
  let userDragging = false;
  let cameraTexHasLivePixels = false;
  let cameraTexHasMipmaps = false;
  let lastCameraVideoWidth = 0;
  let lastCameraVideoHeight = 0;
  let audioTexHasLiveData = false;
  /** @type {import("./audio-gpu.js").FrameAudioUniforms} */
  let frozenFrameAudio = {
    audio: [0, 0, 0, 0],
    beatPulse: 0,
    audioActive: 0,
    audioReact: settings.audio.reactivity,
    beatDelta: 0,
  };
  /** @type {Set<any>} */
  const capturedVideoTracks = new Set();

  /**
   * Resizes the canvas and offscreen shader layer target.
   *
   * @param {number} width
   * @param {number} height
   * @returns {void}
   */
  function setSize(width, height) {
    if (disposed) return;
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
      resizeShaderLayerTarget(gl, shaderLayerTarget, w, h);
      resizeShaderLayerTarget(gl, cameraInputTarget, w, h);
    }
  }

  /**
   * Applies updated avatar settings, resizing the canvas if `resolution` changed.
   *
   * @param {unknown} next
   * @returns {AvatarSettings}
   */
  function setSettings(next) {
    const prevEnabled = settings.enabled;
    const prevRes = settings.resolution;
    const prevFps = settings.fps;
    settings = mergeAvatarSettings(settings, next);
    if (autoSizeCanvas && ((!prevEnabled && settings.enabled) || settings.resolution !== prevRes)) {
      const dims = resolveAvatarDimensions(settings.resolution);
      setSize(dims.width, dims.height);
    }
    if (settings.fps !== prevFps) {
      for (const track of capturedVideoTracks) {
        if (typeof track.applyConstraints === "function") {
          Promise.resolve(track.applyConstraints({ frameRate: settings.fps })).catch(() => {});
        }
      }
      if (running && doc?.hidden) {
        restartBackgroundTimer();
      }
    }
    return getSettings();
  }

  /** @returns {AvatarSettings} */
  function getSettings() {
    return sanitizeAvatarSettings(settings);
  }

  /**
   * @param {(() => AvatarAudioSamples | null) | null} reader
   * @returns {void}
   */
  function setAudioReader(reader) {
    audioReader = typeof reader === "function" ? reader : null;
    if (!audioReader) {
      analyzer.reset();
    }
  }

  /**
   * @param {any | null} video
   * @returns {void}
   */
  function setCameraVideo(video) {
    cameraVideo = video ?? null;
  }

  function clearTargetFbo(fbo) {
    if (!fbo || typeof gl.clearColor !== "function" || typeof gl.clear !== "function") {
      return;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.clearColor(0.0, 0.0, 0.0, 0.0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  function applyCustomProgram(nextProgram, nextGlsl) {
    const prevProgram = programs.custom;
    programs.custom = nextProgram;
    uCustom = lookupCustomUniforms(nextProgram);
    activeCustomGlsl = nextGlsl;
    if (prevProgram) gl.deleteProgram(prevProgram);
    clearTargetFbo(shaderLayerTarget.fbo);
    clearTargetFbo(cameraInputTarget.fbo);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    Object.assign(customCam, DEFAULT_CUSTOM_CAMERA);
    Object.assign(customTarget, DEFAULT_CUSTOM_CAMERA);
  }

  /**
   * Atomically validates, compiles, and swaps the custom fragment shader program,
   * preserving the previously active working program on failure.
   *
   * @param {string} glslSource
   * @returns {{ ok: boolean, error: string | null }}
   */
  function setCustomShader(glslSource) {
    if (disposed) {
      return { ok: false, error: "Avatar engine is disposed." };
    }
    const trimmed = typeof glslSource === "string" ? glslSource.trim() : "";
    if (!trimmed) {
      try {
        const nextProgram = createProgram(gl, VERTEX_SHADER, DEFAULT_CUSTOM_FRAGMENT_SHADER);
        applyCustomProgram(nextProgram, DEFAULT_CUSTOM_FRAGMENT_SHADER);
        return { ok: true, error: null };
      } catch (err) {
        const msg = err && typeof err === "object" && "message" in err
          ? String(err.message)
          : String(err);
        return { ok: false, error: msg };
      }
    }

    const check = validateCustomGlsl(trimmed);
    if (!check.ok) {
      return { ok: false, error: check.error };
    }

    let nextProgram;
    try {
      nextProgram = createProgram(gl, VERTEX_SHADER, check.glsl);
    } catch (err) {
      const msg = err && typeof err === "object" && "message" in err
        ? String(err.message)
        : String(err);
      return { ok: false, error: msg };
    }

    applyCustomProgram(nextProgram, check.glsl);
    return { ok: true, error: null };
  }

  /** @returns {string} */
  function getCustomShader() {
    return activeCustomGlsl;
  }

  if (typeof options.initialCustomShader === "string" && options.initialCustomShader.trim()) {
    setCustomShader(options.initialCustomShader);
  }

  /** @param {any} event */
  function handleContextLost(event) {
    event?.preventDefault?.();
    if (settings.shader === "custom") {
      settings = mergeAvatarSettings(settings, { shader: "voice" });
    }
    if (typeof options.onContextLost === "function") {
      try {
        options.onContextLost("WebGL2 context lost; fell back to Voice Orb.");
      } catch {
        // Ignore callback exceptions
      }
    }
  }

  if (typeof canvas.addEventListener === "function") {
    canvas.addEventListener("webglcontextlost", handleContextLost);
  }

  /**
   * Tracks whether the user is actively dragging the preview canvas so idle
   * Horizon spring-back does not fight pointer input.
   *
   * @param {boolean} active
   * @returns {void}
   */
  function setDragging(active) {
    userDragging = Boolean(active);
  }

  /**
   * Adjusts orbit angles or Horizon steer offset by pixel deltas.
   *
   * @param {number} dx
   * @param {number} dy
   * @returns {void}
   */
  function orbitBy(dx, dy) {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    if (settings.shader === "singularity") {
      singTarget.yaw -= dx * 0.007;
      singTarget.pitch = Math.max(-1.35, Math.min(1.35, singTarget.pitch + dy * 0.007));
    } else if (settings.shader === "horizon") {
      horizonTarget.x = Math.max(-1.0, Math.min(1.0, horizonTarget.x + dx * 0.005));
      horizonTarget.y = Math.max(-0.55, Math.min(0.65, horizonTarget.y - dy * 0.005));
    } else if (settings.shader === "custom") {
      customTarget.yaw -= dx * 0.006;
      customTarget.pitch = Math.max(-1.25, Math.min(1.25, customTarget.pitch + dy * 0.006));
    } else {
      voiceTarget.yaw -= dx * 0.006;
      voiceTarget.pitch = Math.max(-1.2, Math.min(1.2, voiceTarget.pitch + dy * 0.006));
    }
  }

  /**
   * Scales camera orbit distance or Horizon altitude (for wheel/zoom interaction).
   *
   * @param {number} factor
   * @returns {void}
   */
  function zoomBy(factor) {
    if (!Number.isFinite(factor) || factor <= 0) return;
    if (settings.shader === "singularity") {
      singTarget.distance = Math.max(4.2, Math.min(15.0, singTarget.distance * factor));
    } else if (settings.shader === "horizon") {
      horizonTarget.altitude = Math.max(0.75, Math.min(3.6, horizonTarget.altitude * factor));
    } else if (settings.shader === "custom") {
      customTarget.distance = Math.max(2.0, Math.min(12.0, customTarget.distance * factor));
    } else {
      voiceTarget.distance = Math.max(2.3, Math.min(5.6, voiceTarget.distance * factor));
    }
  }

  /**
   * Resets the active shader's orbit camera (or all shaders when `allShaders` is `true`)
   * to its default position.
   * @param {boolean} [allShaders=false]
   */
  function resetCamera(allShaders = false) {
    if (allShaders) {
      Object.assign(singTarget, DEFAULT_SINGULARITY_CAMERA);
      Object.assign(horizonTarget, DEFAULT_HORIZON_CAMERA);
      Object.assign(voiceTarget, DEFAULT_VOICE_CAMERA);
      Object.assign(customTarget, DEFAULT_CUSTOM_CAMERA);
      return;
    }
    if (settings.shader === "singularity") {
      Object.assign(singTarget, DEFAULT_SINGULARITY_CAMERA);
    } else if (settings.shader === "horizon") {
      Object.assign(horizonTarget, DEFAULT_HORIZON_CAMERA);
    } else if (settings.shader === "custom") {
      Object.assign(customTarget, DEFAULT_CUSTOM_CAMERA);
    } else {
      Object.assign(voiceTarget, DEFAULT_VOICE_CAMERA);
    }
  }

  function finishFrame(now) {
    for (const track of capturedVideoTracks) {
      if (typeof track.requestFrame === "function") {
        try {
          track.requestFrame();
        } catch {
          // Ignore manual frame push errors on ended tracks
        }
      }
    }

    framesRendered++;
    fpsWindowFrames++;
    if (now - fpsWindowStart >= 500) {
      measuredFps = Math.round((fpsWindowFrames * 1000) / (now - fpsWindowStart));
      fpsWindowFrames = 0;
      fpsWindowStart = now;
    }
  }

  /**
   * Renders a single frame of the active avatar shader (and optional camera composite).
   *
   * @param {number} [now=performance.now()]
   * @returns {void}
   */
  function renderFrame(now = performance.now()) {
    if (disposed) return;
    const safeNow = Number.isFinite(now) ? now : performance.now();

    if (!settings.enabled) {
      lastFrameNow = safeNow;
      lastBeatPulse = 0;
      analyzer.reset();
      frozenFrameAudio = {
        audio: [0, 0, 0, 0],
        beatPulse: 0,
        audioActive: 0,
        audioReact: settings.audio.reactivity,
        beatDelta: 0,
      };
      if (audioTexHasLiveData) {
        packAudioTextureData(null, null, settings.audio.gain, false, audioTexBuf);
        try {
          uploadAudioTexture(gl, audioTex, audioTexBuf, AUDIO_TEX_WIDTH);
        } catch {
          // Ignore transient WebGL audio texture upload errors
        }
        audioTexHasLiveData = false;
      }

      let camUploaded = false;
      if (cameraVideo) {
        if (!settings.paused) {
          try {
            camUploaded = uploadCameraTexture(gl, cameraTex, cameraVideo, false);
            if (camUploaded) {
              cameraTexHasLivePixels = true;
              cameraTexHasMipmaps = false;
              lastCameraVideoWidth = cameraVideo.videoWidth ?? 0;
              lastCameraVideoHeight = cameraVideo.videoHeight ?? 0;
            }
          } catch {
            camUploaded = false;
          }
        }
      } else if (cameraTexHasLivePixels) {
        try {
          clearCameraTexture(gl, cameraTex);
        } catch {
          // Ignore transient GPU texture reset errors
        }
        cameraTexHasLivePixels = false;
        cameraTexHasMipmaps = false;
        lastCameraVideoWidth = 0;
        lastCameraVideoHeight = 0;
      }

      const hasLiveCamera = camUploaded || (Boolean(cameraVideo) && cameraTexHasLivePixels);
      if (hasLiveCamera) {
        const camW = settings.paused
          ? (lastCameraVideoWidth || cameraVideo?.videoWidth || 0)
          : (cameraVideo?.videoWidth ?? 0);
        const camH = settings.paused
          ? (lastCameraVideoHeight || cameraVideo?.videoHeight || 0)
          : (cameraVideo?.videoHeight ?? 0);
        if (autoSizeCanvas && camW > 0 && camH > 0) {
          setSize(camW, camH);
        }
        gl.bindVertexArray(vao);
        if (typeof gl.disable === "function") {
          gl.disable(gl.BLEND);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.useProgram(programs.cameraPrep);

        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, cameraTex);

        if (uCameraPrep.resolution !== null) {
          gl.uniform2f(uCameraPrep.resolution, canvas.width, canvas.height);
        }
        if (uCameraPrep.cameraResolution !== null) {
          gl.uniform2f(
            uCameraPrep.cameraResolution,
            camW > 0 ? camW : canvas.width,
            camH > 0 ? camH : canvas.height,
          );
        }
        if (uCameraPrep.cameraTex !== null) gl.uniform1i(uCameraPrep.cameraTex, 1);
        if (uCameraPrep.cameraMirror !== null) gl.uniform1f(uCameraPrep.cameraMirror, 0.0);
        if (uCameraPrep.cameraBlur !== null) gl.uniform1f(uCameraPrep.cameraBlur, 0.0);

        gl.drawArrays(gl.TRIANGLES, 0, 3);
      } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, canvas.width, canvas.height);
        if (typeof gl.clearColor === "function" && typeof gl.clear === "function") {
          gl.clearColor(0.04, 0.05, 0.07, 1.0);
          gl.clear(gl.COLOR_BUFFER_BIT);
        }
      }

      finishFrame(safeNow);
      return;
    }

    const rawDt = Math.max(0, Math.min((safeNow - lastFrameNow) * 0.001, 0.1));
    lastFrameNow = safeNow;
    const motionScale = settings.paused ? 0 : settings.reducedMotion ? 0.22 : 1.0;
    const dt = rawDt * motionScale;
    simTime += dt;
    const smooth = settings.paused ? 0 : 1.0 - Math.exp(-10.0 * rawDt);

    const activeShaderSettings = settings[settings.shader];
    const gain = settings.audio.gain;
    const audioReact = settings.audio.reactivity;
    const shaderAudioEnabled = Boolean(
      settings.audio.reactive && (activeShaderSettings?.audioReactive ?? true),
    );

    /** @type {import("./audio-gpu.js").FrameAudioUniforms} */
    let frameAudio;
    if (settings.paused) {
      if (!shaderAudioEnabled) {
        analyzer.reset();
        frozenFrameAudio = {
          audio: [0, 0, 0, 0],
          beatPulse: 0,
          audioActive: 0,
          audioReact,
          beatDelta: 0,
        };
        if (audioTexHasLiveData) {
          packAudioTextureData(null, null, gain, false, audioTexBuf);
          try {
            uploadAudioTexture(gl, audioTex, audioTexBuf, AUDIO_TEX_WIDTH);
          } catch {
            // Ignore transient WebGL audio texture upload errors
          }
          audioTexHasLiveData = false;
        }
      }
      frameAudio = frozenFrameAudio;
    } else {
      let samples = null;
      if (shaderAudioEnabled && audioReader) {
        try {
          samples = audioReader();
        } catch {
          samples = null;
        }
      }
      const audioActive = samples !== null;

      let liveAudio = null;
      if (audioActive && samples) {
        liveAudio = analyzer.update(
          samples.freqData,
          samples.timeData,
          samples.sampleRate,
          samples.fftSize,
          gain,
          rawDt,
        );
        packAudioTextureData(samples.freqData, samples.timeData, gain, true, audioTexBuf);
        audioTexHasLiveData = true;
      } else {
        analyzer.reset();
        packAudioTextureData(null, null, gain, false, audioTexBuf);
        audioTexHasLiveData = false;
      }

      try {
        uploadAudioTexture(gl, audioTex, audioTexBuf, AUDIO_TEX_WIDTH);
      } catch {
        // Ignore transient WebGL audio texture upload errors
      }

      frameAudio = computeFrameAudioUniforms({
        activeShader: settings.shader,
        audioActive,
        shaderAudioEnabled,
        liveAudio,
        beatCount,
        audioReact,
        dt,
      });

      frozenFrameAudio = {
        audio: [
          frameAudio.audio[0],
          frameAudio.audio[1],
          frameAudio.audio[2],
          frameAudio.audio[3],
        ],
        beatPulse: frameAudio.beatPulse,
        audioActive: frameAudio.audioActive,
        audioReact: frameAudio.audioReact,
        beatDelta: 0,
      };
      if (audioActive && shaderAudioEnabled) {
        beatCount += frameAudio.beatDelta;
      }
    }

    lastBeatPulse = frameAudio.beatPulse;

    // Optional camera background layer
    const shaderCameraEnabled = Boolean(
      settings.camera.enabled && (activeShaderSettings?.cameraEnabled ?? true),
    );
    const camEnabled = shaderCameraEnabled && Boolean(cameraVideo);
    let camUploaded = false;
    if (camEnabled) {
      if (settings.paused) {
        if (settings.camera.blur && cameraTexHasLivePixels && !cameraTexHasMipmaps) {
          try {
            cameraTexHasMipmaps = ensureCameraTextureMipmaps(gl, cameraTex);
          } catch {
            // Ignore transient GPU mipmap generation errors
          }
        }
      } else {
        try {
          camUploaded = uploadCameraTexture(gl, cameraTex, cameraVideo, settings.camera.blur);
          if (camUploaded) {
            cameraTexHasLivePixels = true;
            cameraTexHasMipmaps = Boolean(settings.camera.blur);
            lastCameraVideoWidth = cameraVideo?.videoWidth ?? 0;
            lastCameraVideoHeight = cameraVideo?.videoHeight ?? 0;
          }
        } catch {
          camUploaded = false;
        }
      }
    } else if (cameraTexHasLivePixels) {
      try {
        clearCameraTexture(gl, cameraTex);
      } catch {
        // Ignore transient GPU texture reset errors
      }
      cameraTexHasLivePixels = false;
      cameraTexHasMipmaps = false;
      lastCameraVideoWidth = 0;
      lastCameraVideoHeight = 0;
    }
    const camVideoW = settings.paused
      ? (lastCameraVideoWidth || cameraVideo?.videoWidth || 0)
      : (cameraVideo?.videoWidth ?? 0);
    const camVideoH = settings.paused
      ? (lastCameraVideoHeight || cameraVideo?.videoHeight || 0)
      : (cameraVideo?.videoHeight ?? 0);
    const frameCamera = computeFrameCameraUniforms({
      cameraActive: camEnabled,
      shaderCameraEnabled,
      hasFrame: camUploaded || (settings.paused && cameraTexHasLivePixels),
      opacity: settings.camera.opacity,
      blendMode: settings.camera.blendMode,
      mirror: settings.camera.mirror,
      blur: settings.camera.blur,
      videoWidth: camVideoW,
      videoHeight: camVideoH,
    });

    gl.bindVertexArray(vao);
    if (typeof gl.disable === "function") {
      gl.disable(gl.BLEND);
    }

    const customHandlesCamera = settings.shader === "custom" && uCustom.cameraTex !== null;
    const usePostComposite = frameCamera.active && !customHandlesCamera;

    if (customHandlesCamera && frameCamera.active) {
      resizeShaderLayerTarget(gl, cameraInputTarget, canvas.width, canvas.height);
      // Unbind TEXTURE3 before rendering into its FBO attachment to avoid WebGL feedback loops.
      gl.activeTexture(cameraInputTexUnit);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, cameraInputTarget.fbo);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(programs.cameraPrep);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, cameraTex);

      if (uCameraPrep.resolution !== null) {
        gl.uniform2f(uCameraPrep.resolution, canvas.width, canvas.height);
      }
      if (uCameraPrep.cameraResolution !== null) {
        gl.uniform2f(
          uCameraPrep.cameraResolution,
          frameCamera.videoResolution[0],
          frameCamera.videoResolution[1],
        );
      }
      if (uCameraPrep.cameraTex !== null) gl.uniform1i(uCameraPrep.cameraTex, 1);
      if (uCameraPrep.cameraMirror !== null) {
        gl.uniform1f(uCameraPrep.cameraMirror, frameCamera.mirror);
      }
      if (uCameraPrep.cameraBlur !== null) gl.uniform1f(uCameraPrep.cameraBlur, frameCamera.blur);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    if (usePostComposite) {
      resizeShaderLayerTarget(gl, shaderLayerTarget, canvas.width, canvas.height);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, shaderLayerTarget.fbo);
      clearTargetFbo(shaderLayerTarget.fbo);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    gl.viewport(0, 0, canvas.width, canvas.height);

    if (settings.shader === "singularity") {
      if (!userDragging) {
        const drift = 0.06 +
          (frameAudio.audioActive > 0 ? frameAudio.audio[3] * 0.25 * audioReact : 0);
        singTarget.yaw += dt * drift;
      }
      singCam.yaw += (singTarget.yaw - singCam.yaw) * smooth;
      singCam.pitch += (singTarget.pitch - singCam.pitch) * smooth;
      singCam.distance += (singTarget.distance - singCam.distance) * smooth;

      gl.useProgram(programs.singularity);
      gl.uniform2f(uSingularity.resolution, canvas.width, canvas.height);
      gl.uniform1f(uSingularity.time, simTime);
      gl.uniform2f(uSingularity.angles, singCam.yaw, singCam.pitch);
      gl.uniform1f(uSingularity.distance, singCam.distance);
      gl.uniform1f(uSingularity.spin, settings.singularity.spin);
      gl.uniform1f(uSingularity.gravity, settings.singularity.gravity);
      gl.uniform1i(uSingularity.palette, settings.singularity.palette);
      gl.uniform4f(
        uSingularity.audio,
        frameAudio.audio[0],
        frameAudio.audio[1],
        frameAudio.audio[2],
        frameAudio.audio[3],
      );
      gl.uniform1f(uSingularity.beatPulse, frameAudio.beatPulse);
      gl.uniform1f(uSingularity.audioActive, frameAudio.audioActive);
      gl.uniform1f(uSingularity.audioReact, frameAudio.audioReact);
      gl.uniform1i(uSingularity.audioTex, 0);
    } else if (settings.shader === "horizon") {
      if (!userDragging) {
        const spring = 1.0 - Math.exp(-1.8 * dt);
        horizonTarget.x += (0 - horizonTarget.x) * spring;
        horizonTarget.y += (0 - horizonTarget.y) * spring;
      }
      horizonCam.x += (horizonTarget.x - horizonCam.x) * smooth;
      horizonCam.y += (horizonTarget.y - horizonCam.y) * smooth;
      horizonCam.altitude += (horizonTarget.altitude - horizonCam.altitude) * smooth;

      gl.useProgram(programs.horizon);
      gl.uniform2f(uHorizon.resolution, canvas.width, canvas.height);
      gl.uniform1f(uHorizon.time, simTime);
      gl.uniform4f(
        uHorizon.audio,
        frameAudio.audio[0],
        frameAudio.audio[1],
        frameAudio.audio[2],
        frameAudio.audio[3],
      );
      gl.uniform1f(uHorizon.beatPulse, frameAudio.beatPulse);
      gl.uniform1f(uHorizon.audioActive, frameAudio.audioActive);
      gl.uniform1f(uHorizon.audioReact, frameAudio.audioReact);
      gl.uniform1i(uHorizon.audioTex, 0);
      gl.uniform2f(uHorizon.steer, horizonCam.x, horizonCam.y);
      gl.uniform1f(uHorizon.speed, settings.horizon.speed);
      gl.uniform1f(uHorizon.peaks, settings.horizon.peaks);
      gl.uniform1f(uHorizon.altitude, horizonCam.altitude);
      gl.uniform1i(uHorizon.palette, settings.horizon.palette);
    } else if (settings.shader === "custom") {
      if (!userDragging) {
        const drift = 0.06 +
          (frameAudio.audioActive > 0 ? frameAudio.audio[3] * 0.25 * audioReact : 0);
        customTarget.yaw += dt * drift;
      }
      customCam.yaw += (customTarget.yaw - customCam.yaw) * smooth;
      customCam.pitch += (customTarget.pitch - customCam.pitch) * smooth;
      customCam.distance += (customTarget.distance - customCam.distance) * smooth;

      gl.useProgram(programs.custom);
      if (uCustom.resolution !== null) {
        gl.uniform2f(uCustom.resolution, canvas.width, canvas.height);
      }
      if (uCustom.time !== null) gl.uniform1f(uCustom.time, simTime);
      if (uCustom.angles !== null) gl.uniform2f(uCustom.angles, customCam.yaw, customCam.pitch);
      if (uCustom.distance !== null) gl.uniform1f(uCustom.distance, customCam.distance);
      if (uCustom.audio !== null) {
        gl.uniform4f(
          uCustom.audio,
          frameAudio.audio[0],
          frameAudio.audio[1],
          frameAudio.audio[2],
          frameAudio.audio[3],
        );
      }
      if (uCustom.beatPulse !== null) gl.uniform1f(uCustom.beatPulse, frameAudio.beatPulse);
      if (uCustom.audioActive !== null) gl.uniform1f(uCustom.audioActive, frameAudio.audioActive);
      if (uCustom.audioReact !== null) gl.uniform1f(uCustom.audioReact, frameAudio.audioReact);
      if (uCustom.audioTex !== null) gl.uniform1i(uCustom.audioTex, 0);
      if (uCustom.cameraTex !== null) {
        if (frameCamera.active) {
          gl.activeTexture(cameraInputTexUnit);
          gl.bindTexture(gl.TEXTURE_2D, cameraInputTarget.texture);
          gl.uniform1i(uCustom.cameraTex, 3);
        } else {
          gl.activeTexture(gl.TEXTURE1);
          gl.bindTexture(gl.TEXTURE_2D, cameraTex);
          gl.uniform1i(uCustom.cameraTex, 1);
        }
      }
      if (uCustom.cameraActive !== null) {
        gl.uniform1f(uCustom.cameraActive, frameCamera.cameraActive);
      }
      if (uCustom.cameraResolution !== null) {
        gl.uniform2f(
          uCustom.cameraResolution,
          frameCamera.videoResolution[0],
          frameCamera.videoResolution[1],
        );
      }
      if (uCustom.cameraBlur !== null) gl.uniform1f(uCustom.cameraBlur, frameCamera.blur);
      if (uCustom.cameraMirror !== null) gl.uniform1f(uCustom.cameraMirror, frameCamera.mirror);
      if (uCustom.cameraOpacity !== null) gl.uniform1f(uCustom.cameraOpacity, frameCamera.opacity);
    } else {
      if (!userDragging) {
        const speechDrift = 0.08 +
          (frameAudio.audioActive > 0 ? frameAudio.audio[3] * 0.35 * audioReact : 0);
        voiceTarget.yaw += dt * speechDrift;
      }
      voiceCam.yaw += (voiceTarget.yaw - voiceCam.yaw) * smooth;
      voiceCam.pitch += (voiceTarget.pitch - voiceCam.pitch) * smooth;
      voiceCam.distance += (voiceTarget.distance - voiceCam.distance) * smooth;

      gl.useProgram(programs.voice);
      gl.uniform2f(uVoice.resolution, canvas.width, canvas.height);
      gl.uniform1f(uVoice.time, simTime);
      gl.uniform2f(uVoice.angles, voiceCam.yaw, voiceCam.pitch);
      gl.uniform1f(uVoice.distance, voiceCam.distance);
      gl.uniform1f(uVoice.fluid, settings.voice.fluid);
      gl.uniform1f(uVoice.glow, settings.voice.glow);
      gl.uniform1i(uVoice.palette, settings.voice.palette);
      gl.uniform4f(
        uVoice.audio,
        frameAudio.audio[0],
        frameAudio.audio[1],
        frameAudio.audio[2],
        frameAudio.audio[3],
      );
      gl.uniform1f(uVoice.beatPulse, frameAudio.beatPulse);
      gl.uniform1f(uVoice.audioActive, frameAudio.audioActive);
      gl.uniform1f(uVoice.audioReact, frameAudio.audioReact);
      gl.uniform1i(uVoice.audioTex, 0);
    }

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    if (usePostComposite) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(programs.composite);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, cameraTex);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, shaderLayerTarget.texture);

      gl.uniform2f(uComposite.resolution, canvas.width, canvas.height);
      gl.uniform2f(
        uComposite.cameraResolution,
        frameCamera.videoResolution[0],
        frameCamera.videoResolution[1],
      );
      gl.uniform1i(uComposite.cameraTex, 1);
      gl.uniform1i(uComposite.shaderTex, 2);
      gl.uniform1f(uComposite.cameraOpacity, frameCamera.opacity);
      gl.uniform1i(uComposite.cameraBlend, frameCamera.blendMode);
      gl.uniform1f(uComposite.cameraMirror, frameCamera.mirror);
      gl.uniform1f(uComposite.cameraBlur, frameCamera.blur);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    finishFrame(safeNow);
  }

  function clearLoopTimers() {
    if (rafId && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (intervalId !== null) {
      clearInterval(intervalId);
      intervalId = null;
    }
  }

  function restartBackgroundTimer() {
    clearLoopTimers();
    const intervalMs = Math.max(16, Math.round(1000 / Math.max(15, settings.fps)));
    intervalId = setInterval(() => {
      if (!running || disposed) return;
      try {
        renderFrame(performance.now());
      } catch {
        // Keep background timer alive across transient GPU/media exceptions
      }
    }, intervalMs);
  }

  /**
   * @param {number} now
   * @returns {void}
   */
  function tickRaf(now) {
    if (!running || disposed) return;
    if (doc?.hidden) {
      restartBackgroundTimer();
      return;
    }
    const minInterval = 1000 / Math.max(15, settings.fps);
    if (lastDrawNow === 0 || now - lastDrawNow >= minInterval * 0.9) {
      lastDrawNow = now;
      try {
        renderFrame(now);
      } catch {
        // Keep RAF loop alive across transient GPU/media exceptions
      }
    }
    if (running && !disposed) {
      rafId = requestAnimationFrame(tickRaf);
    }
  }

  function handleVisibilityChange() {
    if (!running || disposed) return;
    if (doc?.hidden) {
      restartBackgroundTimer();
    } else {
      clearLoopTimers();
      lastDrawNow = 0;
      lastFrameNow = performance.now();
      rafId = requestAnimationFrame(tickRaf);
    }
  }

  /** Starts the hybrid foreground/background render loop. */
  function start() {
    if (running || disposed) return;
    running = true;
    lastFrameNow = performance.now();
    lastDrawNow = 0;
    fpsWindowStart = lastFrameNow;
    fpsWindowFrames = 0;
    renderFrame(lastFrameNow);

    if (doc && typeof doc.addEventListener === "function") {
      doc.addEventListener("visibilitychange", handleVisibilityChange);
    }
    if (doc?.hidden || typeof requestAnimationFrame !== "function") {
      restartBackgroundTimer();
    } else {
      rafId = requestAnimationFrame(tickRaf);
    }
  }

  /** Stops the render loop cleanly. */
  function stop() {
    if (!running) return;
    running = false;
    clearLoopTimers();
    if (doc && typeof doc.removeEventListener === "function") {
      doc.removeEventListener("visibilitychange", handleVisibilityChange);
    }
  }

  /**
   * Captures a `MediaStream` of the WebGL2 avatar canvas at the requested FPS.
   *
   * @param {number} [fps=settings.fps]
   * @returns {MediaStream}
   */
  function captureStream(fps = settings.fps) {
    if (typeof canvas.captureStream !== "function") {
      throw new Error("canvas.captureStream() is not supported in this browser.");
    }
    const supportsManualFrame = typeof globalThis.CanvasCaptureMediaStreamTrack !== "undefined" &&
      typeof globalThis.CanvasCaptureMediaStreamTrack?.prototype?.requestFrame === "function";
    let stream = canvas.captureStream(supportsManualFrame ? 0 : fps);
    if (supportsManualFrame) {
      const initialTracks = stream && typeof stream.getVideoTracks === "function"
        ? stream.getVideoTracks()
        : [];
      const hasRequestFrame = initialTracks.some((track) =>
        typeof track.requestFrame === "function"
      );
      if (initialTracks.length === 0 || !hasRequestFrame) {
        if (stream && typeof stream.getTracks === "function") {
          for (const track of stream.getTracks()) {
            track.stop?.();
          }
        }
        stream = canvas.captureStream(fps);
      }
    }
    if (stream && typeof stream.getVideoTracks === "function") {
      for (const track of stream.getVideoTracks()) {
        capturedVideoTracks.add(track);
        if (typeof track.addEventListener === "function") {
          track.addEventListener("ended", () => {
            capturedVideoTracks.delete(track);
          });
        }
      }
    }
    return stream;
  }

  /** @returns {{ running: boolean, fps: number, framesRendered: number, shader: string, width: number, height: number, beatPulse: number }} */
  function getStats() {
    return {
      running,
      fps: measuredFps,
      framesRendered,
      shader: settings.shader,
      width: canvas.width,
      height: canvas.height,
      beatPulse: lastBeatPulse,
    };
  }

  /** Stops rendering and frees WebGL2 programs, textures, VAO, and FBO resources. */
  function dispose() {
    if (disposed) return;
    stop();
    disposed = true;
    capturedVideoTracks.clear();
    if (typeof canvas.removeEventListener === "function") {
      canvas.removeEventListener("webglcontextlost", handleContextLost);
    }
    gl.deleteProgram(programs.voice);
    gl.deleteProgram(programs.singularity);
    gl.deleteProgram(programs.horizon);
    if (programs.custom) gl.deleteProgram(programs.custom);
    gl.deleteProgram(programs.cameraPrep);
    gl.deleteProgram(programs.composite);
    if (audioTex) gl.deleteTexture(audioTex);
    if (cameraTex) gl.deleteTexture(cameraTex);
    if (shaderLayerTarget.texture) gl.deleteTexture(shaderLayerTarget.texture);
    if (shaderLayerTarget.fbo) gl.deleteFramebuffer(shaderLayerTarget.fbo);
    if (cameraInputTarget.texture) gl.deleteTexture(cameraInputTarget.texture);
    if (cameraInputTarget.fbo) gl.deleteFramebuffer(cameraInputTarget.fbo);
    if (vao) gl.deleteVertexArray(vao);
  }

  return {
    setSettings,
    getSettings,
    setCustomShader,
    getCustomShader,
    setAudioReader,
    setCameraVideo,
    setSize,
    orbitBy,
    zoomBy,
    setDragging,
    resetCamera,
    renderFrame,
    start,
    stop,
    captureStream,
    getStats,
    dispose,
  };
}

  return { createAvatarEngine };
  })();
  // --- src/avatar-media-bridge.js ---
  const __mod_src_avatar_media_bridge_js = (() => {
const { createAvatarAudioPipeline } = __mod_src_avatar_audio_pipeline_js;
const { createAvatarEngine } = __mod_src_avatar_engine_js;
const { DEFAULT_VIDEO_CONSTRAINTS } = __mod_src_camera_gpu_js;
const { DEFAULT_AVATAR_SETTINGS, mergeAvatarSettings, resolveAvatarDimensions, sanitizeAvatarSettings } = __mod_src_avatar_settings_js;

/**
 * Virtual camera `deviceId` exposed in `enumerateDevices()`.
 * @type {string}
 */
const VIRTUAL_CAMERA_ID = "shader-avatar-cam";

/**
 * Virtual camera label shown in browser video-call device pickers.
 * @type {string}
 */
const VIRTUAL_CAMERA_LABEL = "Shader Avatar Camera";

/**
 * Virtual microphone `deviceId` exposed in `enumerateDevices()`.
 * @type {string}
 */
const VIRTUAL_MIC_ID = "shader-avatar-mic";

/**
 * Virtual microphone label shown in browser video-call device pickers.
 * @type {string}
 */
const VIRTUAL_MIC_LABEL = "Shader Avatar Mic";

/**
 * Virtual device `groupId` exposed in `enumerateDevices()`.
 * @type {string}
 */
const VIRTUAL_GROUP_ID = "shader-avatar-group";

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
function extractRequestedDeviceId(trackConstraint) {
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
function stripVirtualDeviceId(trackConstraint, virtualId) {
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
function shouldInterceptVideo(constraints, settings) {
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
function shouldInterceptAudio(constraints, settings) {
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

/**
 * Installs a virtual camera + microphone avatar bridge on `mediaDevices`.
 *
 * @param {AvatarMediaBridgeOptions} options
 */
function createAvatarMediaBridge(options) {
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

    if (!hasVirtualCam) {
      list.push(
        /** @type {MediaDeviceInfo} */ ({
          deviceId: VIRTUAL_CAMERA_ID,
          groupId: VIRTUAL_GROUP_ID,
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
        }),
      );
    }

    if (!hasVirtualMic) {
      list.push(
        /** @type {MediaDeviceInfo} */ ({
          deviceId: VIRTUAL_MIC_ID,
          groupId: VIRTUAL_GROUP_ID,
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
        }),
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

  return { VIRTUAL_CAMERA_ID, VIRTUAL_CAMERA_LABEL, VIRTUAL_MIC_ID, VIRTUAL_MIC_LABEL, VIRTUAL_GROUP_ID, extractRequestedDeviceId, stripVirtualDeviceId, shouldInterceptVideo, shouldInterceptAudio, createAvatarMediaBridge };
  })();
  // --- src/extension/page-bridge-entry.js ---
  const __mod_src_extension_page_bridge_entry_js = (() => {
const { createAvatarMediaBridge } = __mod_src_avatar_media_bridge_js;

/**
 * Message channel tag shared between `page-bridge.js` (`MAIN`) and
 * `content-script.js` (`ISOLATED`).
 * @type {string}
 */
const SHADER_AVATAR_MSG_SOURCE = "shader-avatar-extension";

/**
 * Installs the virtual avatar bridge and authenticated `MessageChannel` /
 * `window.postMessage` relay on `win`.
 * Idempotent via `win.__SHADER_AVATAR_BRIDGE_INSTALLED__`.
 *
 * @param {any} [win=globalThis]
 * @returns {{ bridge: ReturnType<typeof createAvatarMediaBridge> | null, dispose: () => void }}
 */
function bootPageBridge(win = globalThis) {
  if (!win || win.__SHADER_AVATAR_BRIDGE_INSTALLED__) {
    return { bridge: null, dispose() {} };
  }
  win.__SHADER_AVATAR_BRIDGE_INSTALLED__ = true;

  const nav = win.navigator;
  if (!nav || !nav.mediaDevices || typeof nav.mediaDevices.getUserMedia !== "function") {
    return { bridge: null, dispose() {} };
  }

  /** @type {string | null} */
  let authToken = null;
  /** @type {MessagePort | null} */
  let authPort = null;

  /** @param {string} type @param {unknown} payload */
  function postToContentScript(type, payload) {
    if (typeof win.postMessage !== "function") return;
    try {
      win.postMessage(
        {
          source: SHADER_AVATAR_MSG_SOURCE,
          type,
          payload,
        },
        "*",
      );
    } catch {
      // Ignore postMessage serialization errors
    }
  }

  const bridge = createAvatarMediaBridge({
    mediaDevices: nav.mediaDevices,
    doc: win.document ?? null,
    AudioContextClass: win.AudioContext ?? win.webkitAudioContext ?? null,
    MediaStreamClass: win.MediaStream ?? globalThis.MediaStream ?? null,
    onStatus(status) {
      postToContentScript("STATUS_UPDATE", status);
    },
  });

  /**
   * Handles messages arriving over the authenticated `MessagePort` or validated
   * against the locked per-document `authToken`.
   *
   * @param {any} data
   */
  function handleAuthenticatedMessage(data) {
    if (!data || data.source !== SHADER_AVATAR_MSG_SOURCE) return;
    if (!authToken || data.token !== authToken) return;

    if (data.type === "SETTINGS_UPDATE" && data.payload) {
      void bridge.updateSettings(data.payload);
    } else if (data.type === "CUSTOM_SHADER_UPDATE" && data.payload) {
      bridge.updateCustomShader(typeof data.payload.glsl === "string" ? data.payload.glsl : "");
    } else if (data.type === "STATUS_REQUEST") {
      postToContentScript("STATUS_UPDATE", bridge.getStatus());
    }
  }

  /** @param {MessageEvent} event */
  function handleMessage(event) {
    if (event.source !== win) return;
    const data = event.data;
    if (!data || data.source !== SHADER_AVATAR_MSG_SOURCE) return;

    if (data.type === "BRIDGE_PING" || data.type === "BRIDGE_HANDSHAKE") {
      const candidateToken = typeof data.token === "string" && data.token.length >= 16
        ? data.token
        : null;

      if (candidateToken) {
        if (authToken === null) {
          authToken = candidateToken;
        }
        if (
          data.token === authToken &&
          !authPort &&
          event.ports &&
          event.ports[0] &&
          typeof event.ports[0].postMessage === "function"
        ) {
          authPort = event.ports[0];
          authPort.onmessage = (portEvent) => {
            handleAuthenticatedMessage(portEvent?.data);
          };
          if (typeof authPort.start === "function") {
            authPort.start();
          }
        }
      }

      if (data.type === "BRIDGE_PING") {
        postToContentScript("BRIDGE_PONG", { installed: true });
      }
      return;
    }

    if (data.type === "SETTINGS_UPDATE" && data.payload) {
      // If a MessageChannel port is established, only accept updates over the port.
      // Otherwise require the unguessable per-document session token.
      if (!authPort && authToken !== null && data.token === authToken) {
        void bridge.updateSettings(data.payload);
      }
      return;
    }

    if (data.type === "CUSTOM_SHADER_UPDATE" && data.payload) {
      if (!authPort && authToken !== null && data.token === authToken) {
        bridge.updateCustomShader(typeof data.payload.glsl === "string" ? data.payload.glsl : "");
      }
      return;
    }

    if (data.type === "STATUS_REQUEST") {
      if (authToken === null || data.token === authToken) {
        postToContentScript("STATUS_UPDATE", bridge.getStatus());
      }
    }
  }

  if (typeof win.addEventListener === "function") {
    win.addEventListener("message", handleMessage);
  }

  postToContentScript("SETTINGS_REQUEST", null);
  postToContentScript("STATUS_UPDATE", bridge.getStatus());

  return {
    bridge,
    dispose() {
      if (typeof win.removeEventListener === "function") {
        win.removeEventListener("message", handleMessage);
      }
      if (authPort && typeof authPort.close === "function") {
        try {
          authPort.close();
        } catch {
          // Ignore port close errors
        }
      }
      authPort = null;
      authToken = null;
      void bridge.uninstall();
      win.__SHADER_AVATAR_BRIDGE_INSTALLED__ = false;
    },
  };
}

if (typeof globalThis.window !== "undefined" && typeof globalThis.navigator !== "undefined") {
  bootPageBridge(globalThis.window);
}

  return { SHADER_AVATAR_MSG_SOURCE, bootPageBridge };
  })();
})();
