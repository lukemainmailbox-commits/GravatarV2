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
export const BASS_RANGE = [20, 160];

/**
 * Inclusive-low, exclusive-high frequency range in Hz for the mid band.
 * @type {readonly [number, number]}
 */
export const MID_RANGE = [160, 1400];

/**
 * Inclusive-low, exclusive-high frequency range in Hz for the high band.
 * @type {readonly [number, number]}
 */
export const HIGH_RANGE = [1400, 8000];

/**
 * Width (in texels) of the 2-row WebGL2 audio data texture (`512 x 2`).
 * Row 0 stores the FFT spectrum; row 1 stores the time-domain waveform.
 * @type {number}
 */
export const AUDIO_TEX_WIDTH = 512;

/**
 * Default Web Audio `AnalyserNode` configuration tuned for music reactivity.
 * @type {Readonly<{ fftSize: number, smoothingTimeConstant: number, minDecibels: number, maxDecibels: number }>}
 */
export const ANALYSER_CONFIG = Object.freeze({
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
export function clamp01(v) {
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
export function hzToBin(hz, sampleRate, fftSize) {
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
export function computeBands(freqData, timeData, sampleRate, fftSize, gain = 1.0) {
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
export function createAudioAnalyzer() {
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
export function packAudioTextureData(freqData, timeData, gain = 1.0, active = true, target = null) {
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
