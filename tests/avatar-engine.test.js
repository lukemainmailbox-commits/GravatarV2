import assert from "node:assert/strict";
import {
  CAMERA_PREP_FRAGMENT_SHADER,
  DEFAULT_CUSTOM_CAMERA,
  DEFAULT_HORIZON_CAMERA,
  HORIZON_FRAGMENT_SHADER,
} from "../src/shaders/avatar-shaders.js";
import { createAvatarEngine } from "../src/avatar-engine.js";

function createFakeWebGL2Canvas(options = {}) {
  const uniformValues = new Map();
  let currentProgram = null;
  const programUniforms = new Map();
  const createdPrograms = [];
  const texImageCalls = [];
  const texSubImageCalls = [];
  const generateMipmapCalls = [];
  let nextId = 1;
  let throwOnCameraTexImage = false;
  let throwOnAudioTexSubImage = false;
  let compileSuccess = true;
  let compileErrorLog = "ERROR: 0:5: syntax error";
  const deletedPrograms = [];
  const deletedTextures = [];
  const deletedFramebuffers = [];
  const createdFramebuffers = [];
  const disableCalls = [];
  const clearCalls = [];
  const drawCalls = [];
  let lastClearColor = null;
  let currentFramebuffer = null;
  const canvasListeners = new Map();

  const gl = {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    TEXTURE0: 0x84c0,
    TEXTURE1: 0x84c1,
    TEXTURE2: 0x84c2,
    TEXTURE3: 0x84c3,
    TEXTURE_2D: 0x0de1,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    CLAMP_TO_EDGE: 0x812f,
    LINEAR: 0x2601,
    LINEAR_MIPMAP_LINEAR: 0x2703,
    UNPACK_ALIGNMENT: 0x0cf5,
    R8: 0x8229,
    RED: 0x1903,
    RGBA: 0x1908,
    RGBA8: 0x8058,
    UNSIGNED_BYTE: 0x1401,
    FRAMEBUFFER: 0x8d40,
    COLOR_ATTACHMENT0: 0x8ce0,
    COLOR_BUFFER_BIT: 0x4000,
    BLEND: 0x0be2,
    TRIANGLES: 0x0004,

    createShader: (type) => ({ id: nextId++, type, source: "" }),
    shaderSource(shader, source) {
      if (shader) shader.source = source;
    },
    compileShader() {},
    getShaderParameter: () => compileSuccess,
    getShaderInfoLog: () => (compileSuccess ? "" : compileErrorLog),
    deleteShader() {},
    createProgram() {
      const prog = { id: nextId++, fsSource: "", drawCount: 0, uniformValues: new Map() };
      createdPrograms.push(prog);
      return prog;
    },
    attachShader(prog, shader) {
      if (prog && shader?.type === gl.FRAGMENT_SHADER) {
        prog.fsSource = shader.source;
      }
    },
    linkProgram() {},
    getProgramParameter: () => true,
    getProgramInfoLog: () => "",
    deleteProgram(prog) {
      deletedPrograms.push(prog);
    },
    useProgram(prog) {
      currentProgram = prog;
    },
    getUniformLocation(prog, name) {
      if (options.respectDeclaredUniforms && prog?.fsSource) {
        const declaredRe = new RegExp(`\\b${name}\\b`);
        if (!declaredRe.test(prog.fsSource)) {
          return null;
        }
      }
      const loc = { prog, name };
      programUniforms.set(loc, name);
      return loc;
    },
    uniform1f(loc, v) {
      if (loc) {
        uniformValues.set(loc.name, v);
        loc.prog?.uniformValues?.set(loc.name, v);
      }
    },
    uniform1i(loc, v) {
      if (loc) {
        uniformValues.set(loc.name, v);
        loc.prog?.uniformValues?.set(loc.name, v);
      }
    },
    uniform2f(loc, a, b) {
      if (loc) {
        uniformValues.set(loc.name, [a, b]);
        loc.prog?.uniformValues?.set(loc.name, [a, b]);
      }
    },
    uniform4f(loc, a, b, c, d) {
      if (loc) {
        uniformValues.set(loc.name, [a, b, c, d]);
        loc.prog?.uniformValues?.set(loc.name, [a, b, c, d]);
      }
    },
    createVertexArray: () => ({ id: nextId++ }),
    bindVertexArray() {},
    deleteVertexArray() {},
    createTexture: () => ({ id: nextId++ }),
    deleteTexture(tex) {
      deletedTextures.push(tex);
    },
    activeTexture() {},
    bindTexture() {},
    texParameteri() {},
    pixelStorei() {},
    texImage2D(_t, _l, _if, _w, _h, _b, _f, _ty, pixels) {
      texImageCalls.push(Array.from(arguments));
      // Camera texture uploads pass the video object as 6th arg when texImage2D(target, level, internal, format, type, source)
      if (throwOnCameraTexImage && pixels === undefined && arguments.length === 6) {
        throw new Error("Transient GPU video upload error");
      }
    },
    texSubImage2D() {
      texSubImageCalls.push(Array.from(arguments));
      if (throwOnAudioTexSubImage) {
        throw new Error("Transient GPU audio upload error");
      }
    },
    generateMipmap(target) {
      generateMipmapCalls.push(target);
    },
    createFramebuffer() {
      const fbo = { id: nextId++ };
      createdFramebuffers.push(fbo);
      return fbo;
    },
    bindFramebuffer(_target, fbo) {
      currentFramebuffer = fbo ?? null;
    },
    framebufferTexture2D() {},
    deleteFramebuffer(fbo) {
      deletedFramebuffers.push(fbo);
    },
    disable(cap) {
      disableCalls.push(cap);
    },
    clearColor(r, g, b, a) {
      lastClearColor = [r, g, b, a];
    },
    clear(mask) {
      clearCalls.push({
        mask,
        fbo: currentFramebuffer,
        color: lastClearColor,
        drawCountAtClear: drawCalls.length,
      });
    },
    viewport() {},
    drawArrays() {
      if (currentProgram) {
        currentProgram.drawCount++;
      }
      drawCalls.push({ program: currentProgram, fbo: currentFramebuffer });
    },
  };

  const capturedTracks = [];
  const captureStreamCalls = [];
  const canvas = {
    width: 320,
    height: 180,
    addEventListener(type, fn) {
      const set = canvasListeners.get(type) ?? new Set();
      set.add(fn);
      canvasListeners.set(type, set);
    },
    removeEventListener(type, fn) {
      canvasListeners.get(type)?.delete(fn);
    },
    dispatchCanvasEvent(type, ev = {}) {
      for (const fn of [...(canvasListeners.get(type) ?? [])]) fn(ev);
    },
    getContext(kind) {
      return kind === "webgl2" ? gl : null;
    },
    captureStream(fps) {
      captureStreamCalls.push(fps);
      const emptyTracks = typeof options.emptyVideoTracks === "function"
        ? options.emptyVideoTracks(fps)
        : Boolean(options.emptyVideoTracks);
      if (emptyTracks) {
        return {
          getTracks: () => [],
          getVideoTracks: () => [],
          getAudioTracks: () => [],
        };
      }
      const constraintUpdates = [];
      let requestFrameCalls = 0;
      const track = {
        kind: "video",
        initialFps: fps,
        stopped: false,
        constraintUpdates,
        get requestFrameCalls() {
          return requestFrameCalls;
        },
        requestFrame() {
          requestFrameCalls++;
        },
        async applyConstraints(c) {
          constraintUpdates.push(c);
        },
        addEventListener() {},
        removeEventListener() {},
        stop() {
          this.stopped = true;
        },
      };
      const shouldOmitRequestFrame = typeof options.omitRequestFrame === "function"
        ? options.omitRequestFrame(fps)
        : Boolean(options.omitRequestFrame);
      if (shouldOmitRequestFrame) {
        delete track.requestFrame;
      }
      capturedTracks.push(track);
      return {
        getTracks: () => [track],
        getVideoTracks: () => [track],
        getAudioTracks: () => [],
      };
    },
  };

  return {
    canvas,
    gl,
    uniformValues,
    capturedTracks,
    captureStreamCalls,
    setThrowOnCameraTexImage(v) {
      throwOnCameraTexImage = v;
    },
    setThrowOnAudioTexSubImage(v) {
      throwOnAudioTexSubImage = v;
    },
    setCompileSuccess(v, log = "ERROR: 0:5: syntax error") {
      compileSuccess = v;
      compileErrorLog = log;
    },
    createdPrograms,
    texImageCalls,
    texSubImageCalls,
    generateMipmapCalls,
    deletedPrograms,
    deletedTextures,
    deletedFramebuffers,
    createdFramebuffers,
    disableCalls,
    clearCalls,
    drawCalls,
    getCurrentProgram: () => currentProgram,
    getCurrentFramebuffer: () => currentFramebuffer,
  };
}

Deno.test("tickRaf continues scheduling requestAnimationFrame even if uploadCameraTexture or uploadAudioTexture throws", () => {
  const { canvas, setThrowOnCameraTexImage, setThrowOnAudioTexSubImage } = createFakeWebGL2Canvas();
  const rafQueue = [];
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;

  globalThis.requestAnimationFrame = (cb) => {
    rafQueue.push(cb);
    return rafQueue.length;
  };
  globalThis.cancelAnimationFrame = () => {};

  try {
    const engine = createAvatarEngine(/** @type {any} */ (canvas), {
      initialSettings: {
        camera: { enabled: true },
        audio: { reactive: true },
      },
      cameraVideo: { readyState: 4, videoWidth: 640, videoHeight: 480 },
      audioReader: () => ({
        freqData: new Uint8Array(512).fill(200),
        timeData: new Uint8Array(1024).fill(180),
        sampleRate: 48000,
        fftSize: 1024,
      }),
      doc: /** @type {any} */ ({
        hidden: false,
        addEventListener() {},
        removeEventListener() {},
      }),
    });

    engine.start();
    assert.equal(rafQueue.length, 1);

    // Throw on camera upload during next RAF tick -> must NOT halt RAF loop
    setThrowOnCameraTexImage(true);
    rafQueue.shift()(performance.now() + 50);
    assert.equal(
      rafQueue.length,
      1,
      "RAF loop must continue scheduling after uploadCameraTexture throws",
    );

    // Throw on audio upload during next RAF tick -> must NOT halt RAF loop
    setThrowOnCameraTexImage(false);
    setThrowOnAudioTexSubImage(true);
    rafQueue.shift()(performance.now() + 100);
    assert.equal(
      rafQueue.length,
      1,
      "RAF loop must continue scheduling after uploadAudioTexture throws",
    );

    engine.dispose();
  } finally {
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancelRaf;
  }
});

Deno.test("reducedMotion scales visual simulation dt (0.22x) without slowing audio analyzer.update(rawDt)", () => {
  const envNormal = createFakeWebGL2Canvas();
  const envReduced = createFakeWebGL2Canvas();

  const loudSamples = () => ({
    freqData: new Uint8Array(512).fill(240),
    timeData: new Uint8Array(1024).fill(220),
    sampleRate: 48000,
    fftSize: 1024,
  });

  const engNormal = createAvatarEngine(/** @type {any} */ (envNormal.canvas), {
    initialSettings: {
      reducedMotion: false,
      audio: { reactive: true, gain: 1.0, reactivity: 1.0 },
    },
    audioReader: loudSamples,
    doc: null,
  });
  const engReduced = createAvatarEngine(/** @type {any} */ (envReduced.canvas), {
    initialSettings: { reducedMotion: true, audio: { reactive: true, gain: 1.0, reactivity: 1.0 } },
    audioReader: loudSamples,
    doc: null,
  });

  engNormal.renderFrame(1000);
  engReduced.renderFrame(1000);

  // Advance by 50ms
  engNormal.renderFrame(1050);
  engReduced.renderFrame(1050);

  const normalTime = envNormal.uniformValues.get("u_time");
  const reducedTime = envReduced.uniformValues.get("u_time");
  assert.ok(
    reducedTime < normalTime * 0.3,
    "Visual u_time must be scaled by 0.22x under reducedMotion",
  );

  const normalAudio = envNormal.uniformValues.get("u_audio");
  const reducedAudio = envReduced.uniformValues.get("u_audio");
  assert.deepEqual(
    reducedAudio,
    normalAudio,
    "Audio envelope DSP must advance with rawDt so reducedMotion does not sluggishly damp audio reactivity",
  );

  engNormal.dispose();
  engReduced.dispose();
});

Deno.test("when settings.audio.reactive === false, engine skips audioReader() and resets analyzer", () => {
  const { canvas, uniformValues } = createFakeWebGL2Canvas();
  let readerCalls = 0;

  const engine = createAvatarEngine(/** @type {any} */ (canvas), {
    initialSettings: { audio: { reactive: true, gain: 1.5, reactivity: 1.0 } },
    audioReader: () => {
      readerCalls++;
      return {
        freqData: new Uint8Array(512).fill(255),
        timeData: new Uint8Array(1024).fill(255),
        sampleRate: 48000,
        fftSize: 1024,
      };
    },
    doc: null,
  });

  // Prime analyzer with loud audio
  engine.renderFrame(1000);
  engine.renderFrame(1050);
  assert.equal(readerCalls, 2);
  assert.ok(uniformValues.get("u_audio")[0] > 0.5);

  // Disable audio.reactive -> audioReader must NOT be polled and u_audioActive must be 0
  engine.setSettings({ audio: { reactive: false } });
  const callsBeforeOff = readerCalls;
  engine.renderFrame(1100);
  assert.equal(
    readerCalls,
    callsBeforeOff,
    "audioReader must not be called when audio.reactive === false",
  );
  assert.equal(uniformValues.get("u_audioActive"), 0);

  // Re-enable with silent reader returning null -> analyzer was reset (no stale baseline)
  engine.setAudioReader(() => null);
  engine.setSettings({ audio: { reactive: true } });
  engine.renderFrame(1150);
  assert.equal(uniformValues.get("u_audioActive"), 0);

  engine.dispose();
});

Deno.test("mid-call fps increase updates captureStream track constraints or requestFrame pacing without remaining capped at initial fps", () => {
  const { canvas, capturedTracks } = createFakeWebGL2Canvas();
  const engine = createAvatarEngine(/** @type {any} */ (canvas), {
    initialSettings: { fps: 24 },
    doc: null,
  });

  const stream = engine.captureStream(24);
  assert.equal(stream.getVideoTracks().length, 1);
  assert.equal(capturedTracks.length, 1);

  engine.setSettings({ fps: 60 });
  engine.renderFrame(1000);
  engine.renderFrame(1020);

  const track = capturedTracks[0];
  const updatedConstraints = track.constraintUpdates.some((c) => c.frameRate === 60);
  const manualRequestFrame = track.initialFps === 0 && track.requestFrameCalls >= 2;
  assert.ok(
    updatedConstraints || manualRequestFrame,
    "Mid-call FPS increase must apply new frameRate constraint or drive requestFrame() pacing",
  );

  engine.dispose();
});

Deno.test("setCustomShader swaps custom programs atomically, preserves active program on error, and webglcontextlost falls back to voice", () => {
  const env = createFakeWebGL2Canvas();
  let lostReason = "";
  const engine = createAvatarEngine(/** @type {any} */ (env.canvas), {
    initialSettings: { shader: "custom" },
    doc: null,
    onContextLost(reason) {
      lostReason = reason;
    },
  });

  const validGlsl =
    "#version 300 es\nprecision highp float;\nuniform float u_time;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(sin(u_time),0.0,1.0,1.0);}";
  const okRes = engine.setCustomShader(validGlsl);
  assert.equal(okRes.ok, true);
  assert.equal(engine.getCustomShader(), validGlsl);
  assert.equal(
    env.deletedPrograms.length,
    1,
    "Previous custom program should be deleted after successful swap",
  );

  engine.renderFrame(1000);
  const workingProgram = env.getCurrentProgram();

  // Static validation error keeps previous program active
  const invalidStatic = engine.setCustomShader("void main() {}");
  assert.equal(invalidStatic.ok, false);
  assert.equal(engine.getCustomShader(), validGlsl);

  // WebGL compile error keeps previous program active
  env.setCompileSuccess(false, "ERROR: 0:4: undeclared identifier");
  const badCompile = engine.setCustomShader(validGlsl.replace("sin(u_time)", "badFn(u_time)"));
  assert.equal(badCompile.ok, false);
  assert.match(badCompile.error ?? "", /undeclared identifier/);
  assert.equal(engine.getCustomShader(), validGlsl);

  env.setCompileSuccess(true);
  engine.renderFrame(1030);
  assert.strictEqual(env.getCurrentProgram(), workingProgram);

  // webglcontextlost falls back to voice
  let defaultPrevented = false;
  env.canvas.dispatchCanvasEvent("webglcontextlost", {
    preventDefault() {
      defaultPrevented = true;
    },
  });
  assert.equal(defaultPrevented, true);
  assert.equal(engine.getSettings().shader, "voice");
  assert.match(lostReason, /Voice Orb/i);

  engine.dispose();
});

Deno.test("camera-aware custom shader runs cameraPrep pass, binds TEXTURE3 & camera uniforms, and skips redundant composite", () => {
  const env = createFakeWebGL2Canvas({ respectDeclaredUniforms: true });
  const cameraAwareGlsl = `#version 300 es
precision highp float;
uniform vec2 u_resolution;
uniform sampler2D u_cameraTex;
uniform float u_cameraActive;
uniform vec2 u_cameraResolution;
uniform float u_cameraBlur;
uniform float u_cameraMirror;
uniform float u_cameraOpacity;
out vec4 fragColor;
void main() {
  vec2 uv = gl_FragCoord.xy / max(u_resolution, vec2(1.0));
  vec3 cam = texture(u_cameraTex, uv).rgb;
  fragColor = vec4(mix(vec3(0.05), cam, u_cameraActive * u_cameraOpacity), 1.0);
}`;

  const engine = createAvatarEngine(/** @type {any} */ (env.canvas), {
    initialSettings: {
      shader: "custom",
      camera: { enabled: true, blur: true, mirror: true, opacity: 0.65 },
    },
    initialCustomShader: cameraAwareGlsl,
    cameraVideo: { readyState: 4, videoWidth: 1280, videoHeight: 720 },
    doc: null,
  });

  engine.renderFrame(1000);

  const cameraPrepProg = env.createdPrograms.find((p) =>
    p.fsSource === CAMERA_PREP_FRAGMENT_SHADER
  );
  const compositeProg = env.createdPrograms.find((p) => p.fsSource.includes("u_shaderTex"));
  const customProg = env.createdPrograms.find((p) => p.fsSource === cameraAwareGlsl);
  assert.ok(cameraPrepProg);
  assert.ok(compositeProg);
  assert.ok(customProg);

  assert.equal(cameraPrepProg.drawCount, 1);
  assert.equal(customProg.drawCount, 1);
  assert.equal(compositeProg.drawCount, 0);

  assert.equal(customProg.uniformValues.get("u_cameraTex"), 3);
  assert.equal(customProg.uniformValues.get("u_cameraActive"), 1);
  assert.equal(customProg.uniformValues.get("u_cameraBlur"), 1);
  assert.equal(customProg.uniformValues.get("u_cameraMirror"), 1);
  assert.equal(customProg.uniformValues.get("u_cameraOpacity"), 0.65);
  assert.deepEqual(customProg.uniformValues.get("u_cameraResolution"), [1280, 720]);

  engine.dispose();
});

Deno.test("procedural custom shader omitting u_cameraTex preserves composite layering and skips cameraPrep", () => {
  const env = createFakeWebGL2Canvas({ respectDeclaredUniforms: true });
  const proceduralGlsl = `#version 300 es
precision highp float;
uniform vec2 u_resolution;
uniform float u_time;
out vec4 fragColor;
void main() {
  fragColor = vec4(0.1, 0.3, 0.8 + 0.1 * sin(u_time), 1.0);
}`;

  const engine = createAvatarEngine(/** @type {any} */ (env.canvas), {
    initialSettings: {
      shader: "custom",
      camera: { enabled: true, blur: true, mirror: true, opacity: 0.8 },
    },
    initialCustomShader: proceduralGlsl,
    cameraVideo: { readyState: 4, videoWidth: 1280, videoHeight: 720 },
    doc: null,
  });

  engine.renderFrame(1000);

  const cameraPrepProg = env.createdPrograms.find((p) =>
    p.fsSource === CAMERA_PREP_FRAGMENT_SHADER
  );
  const compositeProg = env.createdPrograms.find((p) => p.fsSource.includes("u_shaderTex"));
  const customProg = env.createdPrograms.find((p) => p.fsSource === proceduralGlsl);
  assert.ok(cameraPrepProg);
  assert.ok(compositeProg);
  assert.ok(customProg);

  assert.equal(cameraPrepProg.drawCount, 0);
  assert.equal(customProg.drawCount, 1);
  assert.equal(compositeProg.drawCount, 1);

  engine.dispose();
});

Deno.test("disabling camera mid-session skips cameraPrep, clears camera texture, binds TEXTURE1 fallback, and dispose cleans up targets", () => {
  const env = createFakeWebGL2Canvas({ respectDeclaredUniforms: true });
  const cameraAwareGlsl = `#version 300 es
precision highp float;
uniform vec2 u_resolution;
uniform sampler2D u_cameraTex;
uniform float u_cameraActive;
out vec4 fragColor;
void main() {
  vec2 uv = gl_FragCoord.xy / max(u_resolution, vec2(1.0));
  fragColor = vec4(texture(u_cameraTex, uv).rgb * u_cameraActive, 1.0);
}`;

  const engine = createAvatarEngine(/** @type {any} */ (env.canvas), {
    initialSettings: {
      shader: "custom",
      camera: { enabled: true, blur: false, mirror: false },
    },
    initialCustomShader: cameraAwareGlsl,
    cameraVideo: { readyState: 4, videoWidth: 1280, videoHeight: 720 },
    doc: null,
  });

  engine.renderFrame(1000);
  const cameraPrepProg = env.createdPrograms.find((p) =>
    p.fsSource === CAMERA_PREP_FRAGMENT_SHADER
  );
  const customProg = env.createdPrograms.find((p) => p.fsSource === cameraAwareGlsl);
  assert.equal(cameraPrepProg.drawCount, 1);
  assert.equal(customProg.uniformValues.get("u_cameraActive"), 1);
  assert.equal(customProg.uniformValues.get("u_cameraTex"), 3);

  const uploadsBeforeDisable = env.texImageCalls.length;
  engine.setSettings({ camera: { enabled: false } });
  engine.renderFrame(1030);

  assert.equal(cameraPrepProg.drawCount, 1, "cameraPrep must not run when camera is disabled");
  assert.equal(customProg.uniformValues.get("u_cameraActive"), 0);
  assert.equal(customProg.uniformValues.get("u_cameraTex"), 1);

  const clearUploads = env.texImageCalls
    .slice(uploadsBeforeDisable)
    .filter((args) => args[3] === 1 && args[4] === 1 && args[8] instanceof Uint8Array);
  assert.equal(
    clearUploads.length,
    1,
    "stale camera texture should be cleared back to 1x1 black pixel",
  );
  assert.deepEqual(Array.from(clearUploads[0][8]), [0, 0, 0, 255]);

  engine.dispose();
  assert.ok(env.deletedPrograms.length >= 6);
  assert.ok(env.deletedTextures.length >= 4);
  assert.ok(env.deletedFramebuffers.length >= 2);
});

Deno.test("enabled: false renders raw unmirrored/unblurred camera passthrough directly to default framebuffer and resizes canvas", () => {
  const env = createFakeWebGL2Canvas({ respectDeclaredUniforms: true });
  let audioReaderCalls = 0;

  const engine = createAvatarEngine(/** @type {any} */ (env.canvas), {
    initialSettings: {
      enabled: false,
      shader: "voice",
      resolution: "720p",
      camera: { enabled: true, mirror: true, blur: true },
    },
    cameraVideo: { readyState: 4, videoWidth: 1920, videoHeight: 1080 },
    audioReader: () => {
      audioReaderCalls++;
      return null;
    },
    doc: null,
  });

  const stream = engine.captureStream(30);
  assert.equal(stream.getVideoTracks().length, 1);

  engine.renderFrame(1000);

  const cameraPrepProg = env.createdPrograms.find((p) =>
    p.fsSource === CAMERA_PREP_FRAGMENT_SHADER
  );
  const compositeProg = env.createdPrograms.find((p) => p.fsSource.includes("u_shaderTex"));
  assert.ok(cameraPrepProg && compositeProg);

  assert.equal(audioReaderCalls, 0, "Disabled engine must not poll audioReader()");
  assert.equal(cameraPrepProg.drawCount, 1);
  assert.equal(compositeProg.drawCount, 0);
  assert.equal(env.drawCalls.length, 1);
  assert.strictEqual(env.drawCalls[0].program, cameraPrepProg);
  assert.equal(env.drawCalls[0].fbo, null, "Passthrough must draw directly to default framebuffer");
  assert.equal(cameraPrepProg.uniformValues.get("u_cameraMirror"), 0);
  assert.equal(cameraPrepProg.uniformValues.get("u_cameraBlur"), 0);
  assert.deepEqual(cameraPrepProg.uniformValues.get("u_cameraResolution"), [1920, 1080]);
  assert.equal(env.canvas.width, 1920);
  assert.equal(env.canvas.height, 1080);

  if (env.capturedTracks[0].initialFps === 0) {
    assert.equal(env.capturedTracks[0].requestFrameCalls, 1);
  }

  // Re-enabling restores configured avatar resolution and renders active shader again
  engine.setSettings({ enabled: true });
  assert.equal(env.canvas.width, 1280);
  assert.equal(env.canvas.height, 720);

  engine.renderFrame(1033);
  assert.equal(env.drawCalls.length > 1, true);
  assert.notStrictEqual(env.drawCalls[env.drawCalls.length - 1].program, cameraPrepProg);

  engine.dispose();
});

Deno.test("enabled: false without ready camera clears default framebuffer, purges stale pixels, and survives upload errors", () => {
  const env = createFakeWebGL2Canvas({ respectDeclaredUniforms: true });
  const rafQueue = [];
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;

  globalThis.requestAnimationFrame = (cb) => {
    rafQueue.push(cb);
    return rafQueue.length;
  };
  globalThis.cancelAnimationFrame = () => {};

  try {
    const engine = createAvatarEngine(/** @type {any} */ (env.canvas), {
      initialSettings: { enabled: false, shader: "singularity" },
      cameraVideo: null,
      doc: /** @type {any} */ ({
        hidden: false,
        addEventListener() {},
        removeEventListener() {},
      }),
    });

    engine.captureStream(30);
    engine.renderFrame(1000);

    assert.equal(env.drawCalls.length, 0, "No shader draw when disabled with no camera");
    assert.equal(env.clearCalls.length, 1);
    assert.equal(env.clearCalls[0].fbo, null);
    assert.equal(env.clearCalls[0].mask, env.gl.COLOR_BUFFER_BIT);
    assert.deepEqual(env.clearCalls[0].color, [0.04, 0.05, 0.07, 1.0]);

    // Upload live camera pixels, then remove cameraVideo -> stale texture must be cleared
    engine.setCameraVideo({ readyState: 4, videoWidth: 640, videoHeight: 480 });
    engine.renderFrame(1033);
    assert.equal(env.drawCalls.length, 1);

    const uploadsBeforeClear = env.texImageCalls.length;
    engine.setCameraVideo(null);
    engine.renderFrame(1066);
    const clearUploads = env.texImageCalls
      .slice(uploadsBeforeClear)
      .filter((args) => args[3] === 1 && args[4] === 1 && args[8] instanceof Uint8Array);
    assert.equal(clearUploads.length, 1);
    assert.deepEqual(Array.from(clearUploads[0][8]), [0, 0, 0, 255]);
    assert.equal(env.clearCalls.length, 2);

    // Throwing uploadCameraTexture in disabled mode keeps RAF loop and requestFrame alive
    engine.setCameraVideo({ readyState: 4, videoWidth: 640, videoHeight: 480 });
    engine.start();
    const callsBeforeErr = env.capturedTracks[0].requestFrameCalls;
    env.setThrowOnCameraTexImage(true);
    rafQueue.shift()(performance.now() + 50);
    assert.equal(
      rafQueue.length,
      1,
      "RAF loop must continue when uploadCameraTexture throws while disabled",
    );
    if (env.capturedTracks[0].initialFps === 0) {
      assert.equal(env.capturedTracks[0].requestFrameCalls, callsBeforeErr + 1);
    }

    engine.dispose();
  } finally {
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancelRaf;
  }
});

Deno.test("captureStream uses captureStream(0) when tracks expose requestFrame(), and falls back to captureStream(fps) when requestFrame is missing or tracks are empty", () => {
  const prevTrackCtor = Object.getOwnPropertyDescriptor(
    globalThis,
    "CanvasCaptureMediaStreamTrack",
  );
  Object.defineProperty(globalThis, "CanvasCaptureMediaStreamTrack", {
    value: { prototype: { requestFrame() {} } },
    configurable: true,
    writable: true,
  });

  try {
    // Happy path: manual requestFrame() supported on returned track
    {
      const env = createFakeWebGL2Canvas();
      const engine = createAvatarEngine(/** @type {any} */ (env.canvas), {
        initialSettings: { fps: 30 },
        doc: null,
      });
      const stream = engine.captureStream(30);
      assert.deepEqual(env.captureStreamCalls, [0]);
      assert.equal(stream.getVideoTracks().length, 1);
      engine.renderFrame(1000);
      assert.equal(env.capturedTracks[0].requestFrameCalls, 1);
      engine.dispose();
    }

    // Sad path: global prototype exists, but captureStream(0) track lacks requestFrame()
    {
      const env = createFakeWebGL2Canvas({
        omitRequestFrame: (fps) => fps === 0,
      });
      const engine = createAvatarEngine(/** @type {any} */ (env.canvas), {
        initialSettings: { fps: 30 },
        doc: null,
      });
      const stream = engine.captureStream(30);
      assert.deepEqual(env.captureStreamCalls, [0, 30]);
      assert.equal(
        env.capturedTracks[0].stopped,
        true,
        "Zero-fps track without requestFrame must be stopped",
      );
      assert.equal(env.capturedTracks[1].stopped, false);
      assert.strictEqual(stream.getVideoTracks()[0], env.capturedTracks[1]);
      engine.dispose();
    }

    // Edge path: captureStream(0) returns empty video tracks
    {
      const env = createFakeWebGL2Canvas({
        emptyVideoTracks: (fps) => fps === 0,
      });
      const engine = createAvatarEngine(/** @type {any} */ (env.canvas), {
        initialSettings: { fps: 30 },
        doc: null,
      });
      const stream = engine.captureStream(30);
      assert.deepEqual(env.captureStreamCalls, [0, 30]);
      assert.equal(stream.getVideoTracks().length, 1);
      assert.equal(stream.getVideoTracks()[0].initialFps, 30);
      engine.dispose();
    }
  } finally {
    if (prevTrackCtor) {
      Object.defineProperty(globalThis, "CanvasCaptureMediaStreamTrack", prevTrackCtor);
    } else {
      delete /** @type {any} */ (globalThis).CanvasCaptureMediaStreamTrack;
    }
  }
});

Deno.test("Horizon program compiles, binds all 12 uHorizon uniforms, handles steering/spring-back/altitude/resetCamera, and deletes program on dispose", () => {
  const env = createFakeWebGL2Canvas({ respectDeclaredUniforms: true });
  const engine = createAvatarEngine(/** @type {any} */ (env.canvas), {
    initialSettings: {
      shader: "horizon",
      horizon: { speed: 1.4, peaks: 1.6, palette: 4, audioReactive: true, cameraEnabled: true },
    },
    cameraVideo: null,
    doc: null,
  });

  const horizonProg = env.createdPrograms.find((p) => p.fsSource === HORIZON_FRAGMENT_SHADER);
  assert.ok(horizonProg, "Expected programs.horizon compiled from HORIZON_FRAGMENT_SHADER");

  engine.renderFrame(1000);
  const expectedUniforms = [
    "u_resolution",
    "u_time",
    "u_audio",
    "u_beatPulse",
    "u_audioActive",
    "u_audioReact",
    "u_audioTex",
    "u_steer",
    "u_speed",
    "u_peaks",
    "u_altitude",
    "u_palette",
  ];
  for (const name of expectedUniforms) {
    assert.ok(
      horizonProg.uniformValues.has(name),
      `Missing uniform binding for ${name} on programs.horizon`,
    );
  }
  assert.equal(horizonProg.uniformValues.get("u_speed"), 1.4);
  assert.equal(horizonProg.uniformValues.get("u_peaks"), 1.6);
  assert.equal(horizonProg.uniformValues.get("u_palette"), 4);
  assert.equal(horizonProg.uniformValues.get("u_altitude"), DEFAULT_HORIZON_CAMERA.altitude);

  // Extreme orbit deltas clamp to x in [-1, 1], y in [-0.55, 0.65]
  engine.setDragging(true);
  engine.orbitBy(5000, -5000);
  for (let i = 0; i < 40; i++) engine.renderFrame(1050 + i * 50);
  const steeredHigh = horizonProg.uniformValues.get("u_steer");
  assert.ok(
    steeredHigh[0] <= 1.0 && steeredHigh[0] > 0.9,
    `Expected clamped x ~1.0, got ${steeredHigh[0]}`,
  );
  assert.ok(
    steeredHigh[1] <= 0.65 && steeredHigh[1] > 0.55,
    `Expected clamped y ~0.65, got ${steeredHigh[1]}`,
  );

  // Non-finite inputs do not corrupt horizon steering or altitude
  engine.orbitBy(NaN, Infinity);
  engine.zoomBy(NaN);
  engine.zoomBy(-2);
  engine.renderFrame(NaN);

  // Release drag -> idle spring-back decays steering toward [0, 0]
  engine.setDragging(false);
  for (let i = 0; i < 60; i++) engine.renderFrame(3100 + i * 50);
  const sprung = horizonProg.uniformValues.get("u_steer");
  assert.ok(Math.abs(sprung[0]) < 0.25, `Expected x spring-back toward 0, got ${sprung[0]}`);
  assert.ok(Math.abs(sprung[1]) < 0.2, `Expected y spring-back toward 0, got ${sprung[1]}`);

  // zoomBy clamps altitude to [0.75, 3.6]
  engine.zoomBy(0.01);
  for (let i = 0; i < 40; i++) engine.renderFrame(6200 + i * 50);
  assert.ok(horizonProg.uniformValues.get("u_altitude") >= 0.75);
  assert.ok(horizonProg.uniformValues.get("u_altitude") < 0.85);

  engine.zoomBy(100);
  for (let i = 0; i < 40; i++) engine.renderFrame(8300 + i * 50);
  assert.ok(horizonProg.uniformValues.get("u_altitude") <= 3.6);
  assert.ok(horizonProg.uniformValues.get("u_altitude") > 3.5);

  // resetCamera restores DEFAULT_HORIZON_CAMERA
  engine.resetCamera();
  for (let i = 0; i < 40; i++) engine.renderFrame(10400 + i * 50);
  assert.ok(
    Math.abs(horizonProg.uniformValues.get("u_altitude") - DEFAULT_HORIZON_CAMERA.altitude) < 0.05,
  );

  engine.dispose();
  assert.ok(env.deletedPrograms.includes(horizonProg), "dispose() must delete programs.horizon");
});

Deno.test("settings.paused freezes u_time, orbit angles, u_audio, and u_beatPulse while skipping audio polling/uploads and keeping WebRTC pumping", () => {
  const prevTrackCtor = Object.getOwnPropertyDescriptor(
    globalThis,
    "CanvasCaptureMediaStreamTrack",
  );
  Object.defineProperty(globalThis, "CanvasCaptureMediaStreamTrack", {
    value: { prototype: { requestFrame() {} } },
    configurable: true,
    writable: true,
  });

  try {
    const env = createFakeWebGL2Canvas();
    let readerCalls = 0;
    let level = 240;
    const engine = createAvatarEngine(/** @type {any} */ (env.canvas), {
      initialSettings: { paused: false, audio: { reactive: true, gain: 1.0, reactivity: 1.0 } },
      audioReader: () => {
        readerCalls++;
        return {
          freqData: new Uint8Array(512).fill(level),
          timeData: new Uint8Array(1024).fill(level),
          sampleRate: 48000,
          fftSize: 1024,
        };
      },
      doc: null,
    });

    engine.captureStream(30);
    engine.renderFrame(1000);
    engine.orbitBy(80, 40);
    engine.renderFrame(1050);

    const frozenTime = env.uniformValues.get("u_time");
    const frozenAngles = [...env.uniformValues.get("u_angles")];
    const frozenAudio = [...env.uniformValues.get("u_audio")];
    const frozenBeat = env.uniformValues.get("u_beatPulse");
    assert.ok(frozenTime > 0);
    assert.ok(frozenAudio[0] > 0);
    assert.equal(engine.getStats().beatPulse, frozenBeat);

    // Pause with changed audio input and pending orbit target delta
    engine.setSettings({ paused: true });
    level = 10;
    const readerBeforePause = readerCalls;
    const audioUploadsBeforePause = env.texSubImageCalls.length;
    const drawsBeforePause = env.drawCalls.length;
    const framesBeforePause = env.capturedTracks[0].requestFrameCalls;

    engine.renderFrame(1100);
    engine.renderFrame(1150);

    assert.equal(env.uniformValues.get("u_time"), frozenTime);
    assert.deepEqual(env.uniformValues.get("u_angles"), frozenAngles);
    assert.deepEqual(env.uniformValues.get("u_audio"), frozenAudio);
    assert.equal(env.uniformValues.get("u_beatPulse"), frozenBeat);
    assert.equal(engine.getStats().beatPulse, frozenBeat);
    assert.equal(readerCalls, readerBeforePause, "audioReader must not be called while paused");
    assert.equal(
      env.texSubImageCalls.length,
      audioUploadsBeforePause,
      "audio texture must not upload while paused",
    );
    assert.equal(
      env.drawCalls.length,
      drawsBeforePause + 2,
      "must continue redrawing for preserveDrawingBuffer: false",
    );
    assert.equal(env.capturedTracks[0].requestFrameCalls, framesBeforePause + 2);

    engine.dispose();
  } finally {
    if (prevTrackCtor) {
      Object.defineProperty(globalThis, "CanvasCaptureMediaStreamTrack", prevTrackCtor);
    } else {
      delete /** @type {any} */ (globalThis).CanvasCaptureMediaStreamTrack;
    }
  }
});

Deno.test("settings.paused freezes camera texture uploads in composite and custom camera-aware modes and resumes smoothly without a time spike", () => {
  // Built-in composite mode
  {
    const env = createFakeWebGL2Canvas({ respectDeclaredUniforms: true });
    const camVideo = { readyState: 4, videoWidth: 1280, videoHeight: 720 };
    let readerCalls = 0;
    const engine = createAvatarEngine(/** @type {any} */ (env.canvas), {
      initialSettings: {
        shader: "voice",
        paused: false,
        camera: { enabled: true, blur: false },
        audio: { reactive: true, gain: 1.0, reactivity: 1.0 },
      },
      cameraVideo: camVideo,
      audioReader: () => {
        readerCalls++;
        return {
          freqData: new Uint8Array(512).fill(210),
          timeData: new Uint8Array(1024).fill(200),
          sampleRate: 48000,
          fftSize: 1024,
        };
      },
      doc: null,
    });

    const compositeProg = env.createdPrograms.find((p) => p.fsSource.includes("u_shaderTex"));
    assert.ok(compositeProg);

    engine.renderFrame(1000);
    engine.renderFrame(1050);
    const timeAtPause = env.uniformValues.get("u_time");
    assert.equal(compositeProg.drawCount, 2);

    engine.setSettings({ paused: true });
    camVideo.videoWidth = 640;
    camVideo.videoHeight = 480;
    const camUploadsBefore = env.texImageCalls.length;
    const audioUploadsBefore = env.texSubImageCalls.length;
    const readerBefore = readerCalls;

    engine.renderFrame(1100);
    engine.renderFrame(6100);

    assert.equal(
      env.texImageCalls.length,
      camUploadsBefore,
      "must not upload camera frames while paused",
    );
    assert.equal(compositeProg.drawCount, 4, "must keep compositing frozen camera texture");
    assert.deepEqual(compositeProg.uniformValues.get("u_cameraResolution"), [1280, 720]);

    // Resume after +5000ms -> dt clamped to <= 0.1s, polling/uploads resume
    engine.setSettings({ paused: false });
    engine.renderFrame(6150);
    const timeAfterResume = env.uniformValues.get("u_time");
    assert.ok(timeAfterResume > timeAtPause);
    assert.ok(timeAfterResume - timeAtPause <= 0.1001, "dt must stay clamped on resume");
    assert.ok(readerCalls > readerBefore);
    assert.ok(env.texSubImageCalls.length > audioUploadsBefore);
    assert.ok(env.texImageCalls.length > camUploadsBefore);

    engine.dispose();
  }

  // Camera-aware custom shader preserves u_cameraActive === 1 and cached resolution while paused
  {
    const env = createFakeWebGL2Canvas({ respectDeclaredUniforms: true });
    const cameraAwareGlsl = `#version 300 es
precision highp float;
uniform vec2 u_resolution;
uniform sampler2D u_cameraTex;
uniform float u_cameraActive;
uniform vec2 u_cameraResolution;
out vec4 fragColor;
void main() {
  fragColor = vec4(texture(u_cameraTex, gl_FragCoord.xy / max(u_resolution, vec2(1.0))).rgb * u_cameraActive, 1.0);
}`;
    const camVideo = { readyState: 4, videoWidth: 1280, videoHeight: 720 };
    const engine = createAvatarEngine(/** @type {any} */ (env.canvas), {
      initialSettings: {
        shader: "custom",
        paused: false,
        camera: { enabled: true, blur: false },
      },
      initialCustomShader: cameraAwareGlsl,
      cameraVideo: camVideo,
      doc: null,
    });
    const customProg = env.createdPrograms.find((p) => p.fsSource === cameraAwareGlsl);
    assert.ok(customProg);

    engine.renderFrame(1000);
    const camUploadsBefore = env.texImageCalls.length;
    engine.setSettings({ paused: true });
    camVideo.videoWidth = 320;
    camVideo.videoHeight = 240;
    engine.renderFrame(1050);

    assert.equal(env.texImageCalls.length, camUploadsBefore);
    assert.equal(customProg.uniformValues.get("u_cameraActive"), 1);
    assert.deepEqual(customProg.uniformValues.get("u_cameraResolution"), [1280, 720]);

    engine.dispose();
  }
});

Deno.test("enabled: false with settings.paused freezes webcam passthrough uploads while keeping cameraPrep and requestFrame pumping", () => {
  const prevTrackCtor = Object.getOwnPropertyDescriptor(
    globalThis,
    "CanvasCaptureMediaStreamTrack",
  );
  Object.defineProperty(globalThis, "CanvasCaptureMediaStreamTrack", {
    value: { prototype: { requestFrame() {} } },
    configurable: true,
    writable: true,
  });

  try {
    const env = createFakeWebGL2Canvas({ respectDeclaredUniforms: true });
    const camVideo = { readyState: 4, videoWidth: 1920, videoHeight: 1080 };
    const engine = createAvatarEngine(/** @type {any} */ (env.canvas), {
      initialSettings: { enabled: false, paused: false },
      cameraVideo: camVideo,
      doc: null,
    });
    const cameraPrepProg = env.createdPrograms.find((p) =>
      p.fsSource === CAMERA_PREP_FRAGMENT_SHADER
    );
    assert.ok(cameraPrepProg);

    engine.captureStream(30);
    engine.renderFrame(1000);
    assert.equal(cameraPrepProg.drawCount, 1);

    engine.setSettings({ paused: true });
    camVideo.videoWidth = 640;
    camVideo.videoHeight = 480;
    const uploadsBefore = env.texImageCalls.length;
    const framesBefore = env.capturedTracks[0].requestFrameCalls;

    engine.renderFrame(1033);
    engine.renderFrame(1066);

    assert.equal(
      env.texImageCalls.length,
      uploadsBefore,
      "passthrough must not upload new camera frames while paused",
    );
    assert.equal(
      cameraPrepProg.drawCount,
      3,
      "passthrough must keep redrawing frozen camera texture",
    );
    assert.deepEqual(cameraPrepProg.uniformValues.get("u_cameraResolution"), [1920, 1080]);
    assert.equal(env.capturedTracks[0].requestFrameCalls, framesBefore + 2);

    engine.dispose();
  } finally {
    if (prevTrackCtor) {
      Object.defineProperty(globalThis, "CanvasCaptureMediaStreamTrack", prevTrackCtor);
    } else {
      delete /** @type {any} */ (globalThis).CanvasCaptureMediaStreamTrack;
    }
  }
});

Deno.test("paused privacy invariants: camera clear, on-demand blur mipmaps without texImage2D, cold-start safety, and audio-off clearing", () => {
  // 1. Disabling camera while paused clears stale texture immediately and stops compositing
  {
    const env = createFakeWebGL2Canvas({ respectDeclaredUniforms: true });
    const engine = createAvatarEngine(/** @type {any} */ (env.canvas), {
      initialSettings: { shader: "voice", paused: false, camera: { enabled: true, blur: false } },
      cameraVideo: { readyState: 4, videoWidth: 1280, videoHeight: 720 },
      doc: null,
    });
    const compositeProg = env.createdPrograms.find((p) => p.fsSource.includes("u_shaderTex"));
    engine.renderFrame(1000);
    assert.equal(compositeProg.drawCount, 1);

    engine.setSettings({ paused: true, camera: { enabled: false } });
    const beforeClear = env.texImageCalls.length;
    engine.renderFrame(1033);

    const clears = env.texImageCalls
      .slice(beforeClear)
      .filter((args) => args[3] === 1 && args[4] === 1 && args[8] instanceof Uint8Array);
    assert.equal(clears.length, 1);
    assert.deepEqual(Array.from(clears[0][8]), [0, 0, 0, 255]);
    assert.equal(compositeProg.drawCount, 1);
    engine.dispose();
  }

  // 2. Detaching cameraVideo while paused clears texture in both enabled and passthrough modes
  {
    const env = createFakeWebGL2Canvas({ respectDeclaredUniforms: true });
    const engine = createAvatarEngine(/** @type {any} */ (env.canvas), {
      initialSettings: { enabled: false, paused: false },
      cameraVideo: { readyState: 4, videoWidth: 640, videoHeight: 480 },
      doc: null,
    });
    engine.renderFrame(1000);
    engine.setSettings({ paused: true });
    engine.setCameraVideo(null);
    const beforeClear = env.texImageCalls.length;
    engine.renderFrame(1033);
    const clears = env.texImageCalls
      .slice(beforeClear)
      .filter((args) => args[3] === 1 && args[4] === 1 && args[8] instanceof Uint8Array);
    assert.equal(clears.length, 1);
    assert.equal(env.clearCalls.length, 1);
    engine.dispose();
  }

  // 3. Enabling Privacy Blur while paused runs generateMipmap once without texImage2D
  {
    const env = createFakeWebGL2Canvas({ respectDeclaredUniforms: true });
    const engine = createAvatarEngine(/** @type {any} */ (env.canvas), {
      initialSettings: { shader: "voice", paused: false, camera: { enabled: true, blur: false } },
      cameraVideo: { readyState: 4, videoWidth: 1280, videoHeight: 720 },
      doc: null,
    });
    engine.renderFrame(1000);
    assert.equal(env.generateMipmapCalls.length, 0);

    engine.setSettings({ paused: true, camera: { blur: true } });
    const uploadsBefore = env.texImageCalls.length;
    engine.renderFrame(1033);
    engine.renderFrame(1066);

    assert.equal(
      env.texImageCalls.length,
      uploadsBefore,
      "blurring frozen frame must not call texImage2D",
    );
    assert.deepEqual(env.generateMipmapCalls, [env.gl.TEXTURE_2D], "must generate mipmaps once");
    engine.dispose();
  }

  // 4. Starting paused before first camera frame never uploads live webcam pixels
  {
    const envEnabled = createFakeWebGL2Canvas({ respectDeclaredUniforms: true });
    const engEnabled = createAvatarEngine(/** @type {any} */ (envEnabled.canvas), {
      initialSettings: { enabled: true, paused: true, camera: { enabled: true } },
      cameraVideo: { readyState: 4, videoWidth: 1280, videoHeight: 720 },
      doc: null,
    });
    const compositeProg = envEnabled.createdPrograms.find((p) =>
      p.fsSource.includes("u_shaderTex")
    );
    const uploadsBefore = envEnabled.texImageCalls.length;
    engEnabled.renderFrame(1000);
    assert.equal(envEnabled.texImageCalls.length, uploadsBefore);
    assert.equal(compositeProg.drawCount, 0);
    engEnabled.dispose();

    const envOff = createFakeWebGL2Canvas({ respectDeclaredUniforms: true });
    const engOff = createAvatarEngine(/** @type {any} */ (envOff.canvas), {
      initialSettings: { enabled: false, paused: true },
      cameraVideo: { readyState: 4, videoWidth: 1280, videoHeight: 720 },
      doc: null,
    });
    const prepProg = envOff.createdPrograms.find((p) => p.fsSource === CAMERA_PREP_FRAGMENT_SHADER);
    const offUploadsBefore = envOff.texImageCalls.length;
    engOff.renderFrame(1000);
    assert.equal(envOff.texImageCalls.length, offUploadsBefore);
    assert.equal(prepProg.drawCount, 0);
    assert.equal(envOff.clearCalls.length, 1);
    engOff.dispose();
  }

  // 5. Disabling audio.reactive or per-shader audioReactive while paused clears frozen audio and uploads silence once
  for (
    const patch of [
      { audio: { reactive: false } },
      { voice: { audioReactive: false } },
    ]
  ) {
    const env = createFakeWebGL2Canvas();
    const engine = createAvatarEngine(/** @type {any} */ (env.canvas), {
      initialSettings: {
        shader: "voice",
        paused: false,
        audio: { reactive: true, gain: 1.0, reactivity: 1.0 },
        voice: { audioReactive: true },
      },
      audioReader: () => ({
        freqData: new Uint8Array(512).fill(245),
        timeData: new Uint8Array(1024).fill(225),
        sampleRate: 48000,
        fftSize: 1024,
      }),
      doc: null,
    });

    engine.renderFrame(1000);
    engine.renderFrame(1050);
    assert.ok(env.uniformValues.get("u_audio")[0] > 0);

    engine.setSettings({ paused: true });
    engine.renderFrame(1100);
    const uploadsBeforeDisable = env.texSubImageCalls.length;

    engine.setSettings(patch);
    engine.renderFrame(1150);
    assert.deepEqual(env.uniformValues.get("u_audio"), [0, 0, 0, 0]);
    assert.equal(env.uniformValues.get("u_beatPulse"), 0);
    assert.equal(env.uniformValues.get("u_audioActive"), 0);
    assert.equal(engine.getStats().beatPulse, 0);
    assert.equal(env.texSubImageCalls.length, uploadsBeforeDisable + 1);

    engine.renderFrame(1200);
    assert.equal(
      env.texSubImageCalls.length,
      uploadsBeforeDisable + 1,
      "silence upload must not repeat",
    );

    engine.dispose();
  }
});

Deno.test("per-shader audioReactive and cameraEnabled gate polling, compositing, and clearCameraTexture cleanly", () => {
  const env = createFakeWebGL2Canvas({ respectDeclaredUniforms: true });
  let readerCalls = 0;

  const engine = createAvatarEngine(/** @type {any} */ (env.canvas), {
    initialSettings: {
      shader: "horizon",
      audio: { reactive: true, gain: 1.0, reactivity: 1.0 },
      camera: { enabled: true, blur: true },
      horizon: { speed: 1.0, peaks: 1.0, palette: 0, audioReactive: false, cameraEnabled: false },
      voice: { fluid: 1.0, glow: 1.0, palette: 0, audioReactive: true, cameraEnabled: true },
    },
    cameraVideo: { readyState: 4, videoWidth: 640, videoHeight: 480 },
    audioReader: () => {
      readerCalls++;
      return {
        freqData: new Uint8Array(512).fill(220),
        timeData: new Uint8Array(1024).fill(200),
        sampleRate: 48000,
        fftSize: 1024,
      };
    },
    doc: null,
  });

  const compositeProg = env.createdPrograms.find((p) => p.fsSource.includes("u_shaderTex"));
  assert.ok(compositeProg);

  // Horizon has both audioReactive: false and cameraEnabled: false
  engine.renderFrame(1000);
  assert.equal(
    readerCalls,
    0,
    "audioReader must not be polled when active shader sets audioReactive: false",
  );
  assert.equal(env.uniformValues.get("u_audioActive"), 0);
  assert.equal(
    compositeProg.drawCount,
    0,
    "composite pass must be skipped when active shader sets cameraEnabled: false",
  );

  // Switching to voice (both true) enables audio polling & camera compositing
  engine.setSettings({ shader: "voice" });
  engine.renderFrame(1033);
  assert.equal(readerCalls, 1);
  assert.equal(env.uniformValues.get("u_audioActive"), 1);
  assert.equal(compositeProg.drawCount, 1);

  // Switching back to horizon clears stale camera texture to 1x1 black pixel
  const uploadsBefore = env.texImageCalls.length;
  engine.setSettings({ shader: "horizon" });
  engine.renderFrame(1066);
  assert.equal(readerCalls, 1);
  assert.equal(compositeProg.drawCount, 1);
  const clearUploads = env.texImageCalls
    .slice(uploadsBefore)
    .filter((args) => args[3] === 1 && args[4] === 1 && args[8] instanceof Uint8Array);
  assert.equal(clearUploads.length, 1);
  assert.deepEqual(Array.from(clearUploads[0][8]), [0, 0, 0, 255]);

  engine.dispose();
});

Deno.test("usePostComposite clears shaderLayerTarget.fbo to transparent black before drawing and disables gl.BLEND", () => {
  const env = createFakeWebGL2Canvas({ respectDeclaredUniforms: true });
  const proceduralGlsl = `#version 300 es
precision highp float;
uniform vec2 u_resolution;
out vec4 fragColor;
void main() {
  fragColor = vec4(0.2, 0.4, 0.9, 1.0);
}`;

  const engine = createAvatarEngine(/** @type {any} */ (env.canvas), {
    initialSettings: {
      shader: "custom",
      camera: { enabled: true, blur: false, mirror: false, opacity: 0.7 },
    },
    initialCustomShader: proceduralGlsl,
    cameraVideo: { readyState: 4, videoWidth: 640, videoHeight: 480 },
    doc: null,
  });

  env.clearCalls.length = 0;
  env.disableCalls.length = 0;

  engine.renderFrame(1000);

  assert.ok(env.disableCalls.includes(env.gl.BLEND), "renderFrame must disable gl.BLEND");
  const layerClear = env.clearCalls.find((c) => c.fbo === env.createdFramebuffers[0]);
  assert.ok(layerClear, "usePostComposite must clear shaderLayerTarget.fbo before drawing");
  assert.equal(layerClear.mask, env.gl.COLOR_BUFFER_BIT);
  assert.deepEqual(layerClear.color, [0, 0, 0, 0]);
  assert.equal(layerClear.drawCountAtClear, 0, "FBO clear must happen before shader draw");

  engine.dispose();
});

Deno.test("setCustomShader clears offscreen FBOs, restores null framebuffer, and resets custom camera only on successful swap", () => {
  const env = createFakeWebGL2Canvas();
  const validGlslA = `#version 300 es
precision highp float;
uniform vec2 u_angles;
uniform float u_distance;
out vec4 fragColor;
void main() {
  fragColor = vec4(u_angles.x, u_angles.y, u_distance, 1.0);
}`;
  const validGlslB = validGlslA.replace("1.0);", "0.9);");

  const engine = createAvatarEngine(/** @type {any} */ (env.canvas), {
    initialSettings: { shader: "custom" },
    doc: null,
  });

  // Move custom camera away from defaults
  engine.setDragging(true);
  engine.orbitBy(120, 80);
  engine.zoomBy(1.5);
  for (let i = 0; i < 40; i++) engine.renderFrame(1000 + i * 50);
  const movedAngles = [...env.uniformValues.get("u_angles")];
  const movedDistance = env.uniformValues.get("u_distance");
  assert.notDeepEqual(movedAngles, [DEFAULT_CUSTOM_CAMERA.yaw, DEFAULT_CUSTOM_CAMERA.pitch]);
  assert.notEqual(movedDistance, DEFAULT_CUSTOM_CAMERA.distance);

  const assertCameraUnchanged = () => {
    const angles = env.uniformValues.get("u_angles");
    assert.ok(Math.abs(angles[0] - movedAngles[0]) < 1e-6);
    assert.ok(Math.abs(angles[1] - movedAngles[1]) < 1e-6);
    assert.ok(Math.abs(env.uniformValues.get("u_distance") - movedDistance) < 1e-6);
  };

  // Sad path: static validation failure must not clear FBOs or reset camera
  const clearsBeforeFail = env.clearCalls.length;
  assert.equal(engine.setCustomShader("void main() {}").ok, false);
  assert.equal(env.clearCalls.length, clearsBeforeFail);
  engine.renderFrame(3100);
  assertCameraUnchanged();

  // Sad path: GPU compile failure must not clear FBOs or reset camera
  env.setCompileSuccess(false, "ERROR: compile failed");
  assert.equal(engine.setCustomShader(validGlslB).ok, false);
  assert.equal(env.clearCalls.length, clearsBeforeFail);
  engine.renderFrame(3150);
  assertCameraUnchanged();
  env.setCompileSuccess(true);

  // Happy path: valid custom shader clears both offscreen FBOs, binds null, resets camera
  const clearsBeforeSwap = env.clearCalls.length;
  assert.equal(engine.setCustomShader(validGlslA).ok, true);
  const swapClears = env.clearCalls.slice(clearsBeforeSwap);
  assert.equal(swapClears.length, 2);
  assert.equal(swapClears[0].fbo, env.createdFramebuffers[0]);
  assert.deepEqual(swapClears[0].color, [0, 0, 0, 0]);
  assert.equal(swapClears[0].mask, env.gl.COLOR_BUFFER_BIT);
  assert.equal(swapClears[1].fbo, env.createdFramebuffers[1]);
  assert.deepEqual(swapClears[1].color, [0, 0, 0, 0]);
  assert.equal(swapClears[1].mask, env.gl.COLOR_BUFFER_BIT);
  assert.equal(env.getCurrentFramebuffer(), null);

  engine.renderFrame(3200);
  assert.deepEqual(env.uniformValues.get("u_angles"), [
    DEFAULT_CUSTOM_CAMERA.yaw,
    DEFAULT_CUSTOM_CAMERA.pitch,
  ]);
  assert.equal(env.uniformValues.get("u_distance"), DEFAULT_CUSTOM_CAMERA.distance);

  // Move camera again and verify empty reset clears both FBOs and resets camera
  engine.orbitBy(100, -60);
  engine.zoomBy(0.75);
  for (let i = 0; i < 40; i++) engine.renderFrame(3250 + i * 50);
  const clearsBeforeReset = env.clearCalls.length;
  assert.equal(engine.setCustomShader("").ok, true);
  const resetClears = env.clearCalls.slice(clearsBeforeReset);
  assert.equal(resetClears.length, 2);
  assert.equal(resetClears[0].fbo, env.createdFramebuffers[0]);
  assert.equal(resetClears[1].fbo, env.createdFramebuffers[1]);
  assert.equal(env.getCurrentFramebuffer(), null);

  engine.renderFrame(5300);
  assert.deepEqual(env.uniformValues.get("u_angles"), [
    DEFAULT_CUSTOM_CAMERA.yaw,
    DEFAULT_CUSTOM_CAMERA.pitch,
  ]);
  assert.equal(env.uniformValues.get("u_distance"), DEFAULT_CUSTOM_CAMERA.distance);

  engine.dispose();
});

Deno.test("minimal WebGL2 mocks lacking disable, clearColor, and clear do not throw", () => {
  const env = createFakeWebGL2Canvas({ respectDeclaredUniforms: true });
  delete env.gl.disable;
  delete env.gl.clearColor;
  delete env.gl.clear;

  const proceduralGlsl = `#version 300 es
precision highp float;
out vec4 fragColor;
void main() {
  fragColor = vec4(0.1, 0.2, 0.3, 1.0);
}`;

  const engine = createAvatarEngine(/** @type {any} */ (env.canvas), {
    initialSettings: {
      shader: "custom",
      camera: { enabled: true, blur: false },
    },
    cameraVideo: { readyState: 4, videoWidth: 640, videoHeight: 480 },
    doc: null,
  });

  engine.renderFrame(1000);
  assert.equal(engine.setCustomShader(proceduralGlsl).ok, true);
  engine.renderFrame(1033);
  assert.equal(engine.setCustomShader("").ok, true);
  engine.renderFrame(1066);
  engine.dispose();
});
