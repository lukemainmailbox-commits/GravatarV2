import { AUDIO_TEX_WIDTH, createAudioAnalyzer, packAudioTextureData } from "./audio-analysis.js";
import { computeFrameAudioUniforms, initAudioTexture, uploadAudioTexture } from "./audio-gpu.js";
import {
  clearCameraTexture,
  computeFrameCameraUniforms,
  createShaderLayerTarget,
  ensureCameraTextureMipmaps,
  initCameraTexture,
  resizeShaderLayerTarget,
  uploadCameraTexture,
} from "./camera-gpu.js";
import {
  CAMERA_PREP_FRAGMENT_SHADER,
  COMPOSITE_FRAGMENT_SHADER,
  DEFAULT_CUSTOM_CAMERA,
  DEFAULT_CUSTOM_FRAGMENT_SHADER,
  DEFAULT_HORIZON_CAMERA,
  DEFAULT_SINGULARITY_CAMERA,
  DEFAULT_VOICE_CAMERA,
  HORIZON_FRAGMENT_SHADER,
  SINGULARITY_FRAGMENT_SHADER,
  VERTEX_SHADER,
  VOICE_ORB_FRAGMENT_SHADER,
} from "./shaders/avatar-shaders.js";
import { validateCustomGlsl } from "./shaders/custom-shader-validator.js";
import {
  DEFAULT_AVATAR_SETTINGS,
  mergeAvatarSettings,
  resolveAvatarDimensions,
  sanitizeAvatarSettings,
} from "./avatar-settings.js";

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
export function createAvatarEngine(canvas, options = {}) {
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
