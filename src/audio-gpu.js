/**
 * @fileoverview WebGL2 audio texture management (`512 x 2` `R8` spectrum +
 * waveform texture) and unified per-frame shader uniform computation for both
 * live-audio and synthetic-BPM modes.
 * @module audio-gpu
 */

import { AUDIO_TEX_WIDTH, clamp01 } from "./audio-analysis.js";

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
export function initAudioTexture(gl, width = AUDIO_TEX_WIDTH) {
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
export function uploadAudioTexture(gl, tex, buffer, width = AUDIO_TEX_WIDTH) {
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
export function computeFrameAudioUniforms({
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
