/**
 * @fileoverview Reusable WebGL2 avatar rendering engine for **Voice Orb** and
 * **Singularity**, with optional camera background compositing, audio-reactive
 * FFT/waveform texture streaming, hybrid foreground/background frame pacing,
 * and `canvas.captureStream(fps)` support for WebRTC video calls.
 * @module avatar-engine
 */

import {
  AUDIO_TEX_WIDTH,
  createAudioAnalyzer,
  packAudioTextureData,
} from "./audio-analysis.js";
import {
  initAudioTexture,
  uploadAudioTexture,
  computeFrameAudioUniforms,
} from "./audio-gpu.js";
import {
  initCameraTexture,
  uploadCameraTexture,
  createShaderLayerTarget,
  resizeShaderLayerTarget,
  computeFrameCameraUniforms,
} from "./camera-gpu.js";
import {
  VERTEX_SHADER,
  SINGULARITY_FRAGMENT_SHADER,
  VOICE_ORB_FRAGMENT_SHADER,
  COMPOSITE_FRAGMENT_SHADER,
  DEFAULT_SINGULARITY_CAMERA,
  DEFAULT_VOICE_CAMERA,
} from "./shaders/avatar-shaders.js";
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
 */

/**
 * Public API returned by {@link createAvatarEngine}.
 * @typedef {Object} AvatarEngine
 * @property {(next: unknown) => AvatarSettings} setSettings
 * @property {() => AvatarSettings} getSettings
 * @property {(reader: (() => AvatarAudioSamples | null) | null) => void} setAudioReader
 * @property {(video: any | null) => void} setCameraVideo
 * @property {(width: number, height: number) => void} setSize
 * @property {(dx: number, dy: number) => void} orbitBy
 * @property {(factor: number) => void} zoomBy
 * @property {(allShaders?: boolean) => void} resetCamera
 * @property {(now?: number) => void} renderFrame
 * @property {() => void} start
 * @property {() => void} stop
 * @property {(fps?: number) => MediaStream} captureStream
 * @property {() => { running: boolean, fps: number, framesRendered: number, shader: string, width: number, height: number }} getStats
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

  const voiceCam = { ...DEFAULT_VOICE_CAMERA };
  const voiceTarget = { ...DEFAULT_VOICE_CAMERA };
  const singCam = { ...DEFAULT_SINGULARITY_CAMERA };
  const singTarget = { ...DEFAULT_SINGULARITY_CAMERA };

  let disposed = false;
  let running = false;
  let rafId = 0;
  let intervalId = /** @type {ReturnType<typeof setInterval> | null} */ (null);
  let lastFrameNow = performance.now();
  let lastDrawNow = 0;
  let simTime = 0;
  let beatCount = 0;
  let framesRendered = 0;
  let fpsWindowStart = performance.now();
  let fpsWindowFrames = 0;
  let measuredFps = 0;
  let userDragging = false;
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
    }
  }

  /**
   * Applies updated avatar settings, resizing the canvas if `resolution` changed.
   *
   * @param {unknown} next
   * @returns {AvatarSettings}
   */
  function setSettings(next) {
    const prevRes = settings.resolution;
    const prevFps = settings.fps;
    settings = mergeAvatarSettings(settings, next);
    if (autoSizeCanvas && settings.resolution !== prevRes) {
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

  /**
   * Adjusts orbit angles by pixel deltas (for interactive preview drag).
   *
   * @param {number} dx
   * @param {number} dy
   * @returns {void}
   */
  function orbitBy(dx, dy) {
    userDragging = true;
    if (settings.shader === "singularity") {
      singTarget.yaw -= dx * 0.007;
      singTarget.pitch = Math.max(-1.35, Math.min(1.35, singTarget.pitch + dy * 0.007));
    } else {
      voiceTarget.yaw -= dx * 0.006;
      voiceTarget.pitch = Math.max(-1.2, Math.min(1.2, voiceTarget.pitch + dy * 0.006));
    }
    userDragging = false;
  }

  /**
   * Scales camera orbit distance (for wheel/zoom interaction).
   *
   * @param {number} factor
   * @returns {void}
   */
  function zoomBy(factor) {
    if (!Number.isFinite(factor) || factor <= 0) return;
    if (settings.shader === "singularity") {
      singTarget.distance = Math.max(4.2, Math.min(15.0, singTarget.distance * factor));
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
      Object.assign(voiceTarget, DEFAULT_VOICE_CAMERA);
      return;
    }
    if (settings.shader === "singularity") {
      Object.assign(singTarget, DEFAULT_SINGULARITY_CAMERA);
    } else {
      Object.assign(voiceTarget, DEFAULT_VOICE_CAMERA);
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

    const rawDt = Math.max(0, Math.min((now - lastFrameNow) * 0.001, 0.1));
    lastFrameNow = now;
    const motionScale = settings.reducedMotion ? 0.22 : 1.0;
    const dt = rawDt * motionScale;
    simTime += dt;
    const smooth = 1.0 - Math.exp(-10.0 * rawDt);

    const gain = settings.audio.gain;
    const audioReact = settings.audio.reactivity;
    const shaderAudioEnabled = settings.audio.reactive;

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
        rawDt
      );
      packAudioTextureData(samples.freqData, samples.timeData, gain, true, audioTexBuf);
    } else {
      analyzer.reset();
      packAudioTextureData(null, null, gain, false, audioTexBuf);
    }

    try {
      uploadAudioTexture(gl, audioTex, audioTexBuf, AUDIO_TEX_WIDTH);
    } catch {
      // Ignore transient WebGL audio texture upload errors
    }

    const frameAudio = computeFrameAudioUniforms({
      activeShader: settings.shader,
      audioActive,
      shaderAudioEnabled,
      liveAudio,
      beatCount,
      audioReact,
      dt,
    });

    if (audioActive && shaderAudioEnabled) {
      beatCount += frameAudio.beatDelta;
    }

    // Optional camera background layer
    const camEnabled = settings.camera.enabled && Boolean(cameraVideo);
    let camUploaded = false;
    if (camEnabled) {
      try {
        camUploaded = uploadCameraTexture(gl, cameraTex, cameraVideo, settings.camera.blur);
      } catch {
        camUploaded = false;
      }
    }
    const frameCamera = computeFrameCameraUniforms({
      cameraActive: camEnabled,
      shaderCameraEnabled: settings.camera.enabled,
      hasFrame: camUploaded,
      opacity: settings.camera.opacity,
      blendMode: settings.camera.blendMode,
      mirror: settings.camera.mirror,
      blur: settings.camera.blur,
      videoWidth: cameraVideo?.videoWidth ?? 0,
      videoHeight: cameraVideo?.videoHeight ?? 0,
    });

    gl.bindVertexArray(vao);

    if (frameCamera.active) {
      resizeShaderLayerTarget(gl, shaderLayerTarget, canvas.width, canvas.height);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, shaderLayerTarget.fbo);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    gl.viewport(0, 0, canvas.width, canvas.height);

    if (settings.shader === "singularity") {
      if (!userDragging) {
        const drift = 0.06 + (frameAudio.audioActive > 0 ? frameAudio.audio[3] * 0.25 * audioReact : 0);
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
        frameAudio.audio[3]
      );
      gl.uniform1f(uSingularity.beatPulse, frameAudio.beatPulse);
      gl.uniform1f(uSingularity.audioActive, frameAudio.audioActive);
      gl.uniform1f(uSingularity.audioReact, frameAudio.audioReact);
      gl.uniform1i(uSingularity.audioTex, 0);
    } else {
      if (!userDragging) {
        const speechDrift = 0.08 + (frameAudio.audioActive > 0 ? frameAudio.audio[3] * 0.35 * audioReact : 0);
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
        frameAudio.audio[3]
      );
      gl.uniform1f(uVoice.beatPulse, frameAudio.beatPulse);
      gl.uniform1f(uVoice.audioActive, frameAudio.audioActive);
      gl.uniform1f(uVoice.audioReact, frameAudio.audioReact);
      gl.uniform1i(uVoice.audioTex, 0);
    }

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    if (frameCamera.active) {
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
        frameCamera.videoResolution[1]
      );
      gl.uniform1i(uComposite.cameraTex, 1);
      gl.uniform1i(uComposite.shaderTex, 2);
      gl.uniform1f(uComposite.cameraOpacity, frameCamera.opacity);
      gl.uniform1i(uComposite.cameraBlend, frameCamera.blendMode);
      gl.uniform1f(uComposite.cameraMirror, frameCamera.mirror);
      gl.uniform1f(uComposite.cameraBlur, frameCamera.blur);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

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
    const stream = canvas.captureStream(supportsManualFrame ? 0 : fps);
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

  /** @returns {{ running: boolean, fps: number, framesRendered: number, shader: string, width: number, height: number }} */
  function getStats() {
    return {
      running,
      fps: measuredFps,
      framesRendered,
      shader: settings.shader,
      width: canvas.width,
      height: canvas.height,
    };
  }

  /** Stops rendering and frees WebGL2 programs, textures, VAO, and FBO resources. */
  function dispose() {
    if (disposed) return;
    stop();
    disposed = true;
    capturedVideoTracks.clear();
    gl.deleteProgram(programs.voice);
    gl.deleteProgram(programs.singularity);
    gl.deleteProgram(programs.composite);
    if (audioTex) gl.deleteTexture(audioTex);
    if (cameraTex) gl.deleteTexture(cameraTex);
    if (shaderLayerTarget.texture) gl.deleteTexture(shaderLayerTarget.texture);
    if (shaderLayerTarget.fbo) gl.deleteFramebuffer(shaderLayerTarget.fbo);
    if (vao) gl.deleteVertexArray(vao);
  }

  return {
    setSettings,
    getSettings,
    setAudioReader,
    setCameraVideo,
    setSize,
    orbitBy,
    zoomBy,
    resetCamera,
    renderFrame,
    start,
    stop,
    captureStream,
    getStats,
    dispose,
  };
}
