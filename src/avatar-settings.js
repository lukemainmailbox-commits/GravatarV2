import { AVATAR_SHADER_IDS, AVATAR_SHADER_META } from "./shaders/avatar-shaders.js";
import {
  MAX_CUSTOM_PROMPT_LENGTH,
  MAX_CUSTOM_TITLE_LENGTH,
  validateCustomGlsl,
} from "./shaders/custom-shader-validator.js";

/**
 * Current portable avatar settings schema version.
 * @type {number}
 */
export const AVATAR_SETTINGS_VERSION = 1;

/**
 * Supported outgoing avatar video resolutions.
 * @type {Readonly<Record<"720p" | "480p" | "360p", Readonly<{ width: number, height: number }>>>}
 */
export const AVATAR_RESOLUTIONS = Object.freeze({
  "720p": Object.freeze({ width: 1280, height: 720 }),
  "480p": Object.freeze({ width: 854, height: 480 }),
  "360p": Object.freeze({ width: 640, height: 360 }),
});

/**
 * Supported outgoing microphone processing modes.
 * @type {readonly ["passthrough", "studio", "mute"]}
 */
export const AVATAR_AUDIO_MODES = Object.freeze(["passthrough", "studio", "mute"]);

/**
 * Supported `getUserMedia` interception modes.
 * @type {readonly ["replace", "virtual-device"]}
 */
export const AVATAR_INTERCEPT_MODES = Object.freeze(["replace", "virtual-device"]);

/**
 * Supported outgoing frame rates.
 * @type {readonly [24, 30, 60]}
 */
export const AVATAR_FPS_OPTIONS = Object.freeze([24, 30, 60]);

/**
 * Supported custom shader generation prompt modes (avatar types).
 * @type {readonly ["character", "scene"]}
 */
export const CUSTOM_PROMPT_MODES = Object.freeze(["character", "scene"]);

/**
 * @typedef {"voice" | "singularity" | "horizon" | "custom"} AvatarShaderId
 * @typedef {"720p" | "480p" | "360p"} AvatarResolutionId
 * @typedef {"passthrough" | "studio" | "mute"} AvatarAudioMode
 * @typedef {"replace" | "virtual-device"} AvatarInterceptMode
 * @typedef {"character" | "scene"} CustomPromptMode
 */

/**
 * @typedef {Object} CustomAvatarSettings
 * @property {string} prompt
 * @property {string} title
 * @property {number} updatedAt
 * @property {boolean} audioReactive
 * @property {boolean} cameraEnabled
 * @property {CustomPromptMode} promptMode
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
export const DEFAULT_AVATAR_SETTINGS = Object.freeze({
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
    promptMode: "character",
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
export function sanitizeAvatarSettings(raw) {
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

  /** @type {CustomPromptMode} */
  const customPromptMode = CUSTOM_PROMPT_MODES.includes(rawCustom.promptMode)
    ? rawCustom.promptMode
    : d.custom.promptMode;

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
      promptMode: customPromptMode,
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
export function mergeAvatarSettings(base, patch) {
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
export function resolveAvatarDimensions(resolution) {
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
export function serializeAvatarSettings(settings, options = {}) {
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
export function parseAvatarSettings(jsonText) {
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
