import assert from "node:assert/strict";
import { createAvatarEngine } from "../src/avatar-engine.js";

function createFakeWebGL2Canvas(options = {}) {
  const uniformValues = new Map();
  let currentProgram = null;
  const programUniforms = new Map();
  let nextId = 1;
  let throwOnCameraTexImage = false;
  let throwOnAudioTexSubImage = false;
  let compileSuccess = true;
  let compileErrorLog = "ERROR: 0:5: syntax error";
  const deletedPrograms = [];
  const canvasListeners = new Map();

  const gl = {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    TEXTURE0: 0x84c0,
    TEXTURE1: 0x84c1,
    TEXTURE2: 0x84c2,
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
    TRIANGLES: 0x0004,

    createShader: () => ({ id: nextId++ }),
    shaderSource() {},
    compileShader() {},
    getShaderParameter: () => compileSuccess,
    getShaderInfoLog: () => (compileSuccess ? "" : compileErrorLog),
    deleteShader() {},
    createProgram: () => ({ id: nextId++ }),
    attachShader() {},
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
      const loc = { prog, name };
      programUniforms.set(loc, name);
      return loc;
    },
    uniform1f(loc, v) {
      if (loc) uniformValues.set(loc.name, v);
    },
    uniform1i(loc, v) {
      if (loc) uniformValues.set(loc.name, v);
    },
    uniform2f(loc, a, b) {
      if (loc) uniformValues.set(loc.name, [a, b]);
    },
    uniform4f(loc, a, b, c, d) {
      if (loc) uniformValues.set(loc.name, [a, b, c, d]);
    },
    createVertexArray: () => ({ id: nextId++ }),
    bindVertexArray() {},
    deleteVertexArray() {},
    createTexture: () => ({ id: nextId++ }),
    deleteTexture() {},
    activeTexture() {},
    bindTexture() {},
    texParameteri() {},
    pixelStorei() {},
    texImage2D(_t, _l, _if, _w, _h, _b, _f, _ty, pixels) {
      // Camera texture uploads pass the video object as 6th arg when texImage2D(target, level, internal, format, type, source)
      if (throwOnCameraTexImage && pixels === undefined && arguments.length === 6) {
        throw new Error("Transient GPU video upload error");
      }
    },
    texSubImage2D() {
      if (throwOnAudioTexSubImage) {
        throw new Error("Transient GPU audio upload error");
      }
    },
    generateMipmap() {},
    createFramebuffer: () => ({ id: nextId++ }),
    bindFramebuffer() {},
    framebufferTexture2D() {},
    deleteFramebuffer() {},
    viewport() {},
    drawArrays() {},
  };

  const capturedTracks = [];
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
      const constraintUpdates = [];
      let requestFrameCalls = 0;
      const track = {
        kind: "video",
        initialFps: fps,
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
        stop() {},
      };
      if (options.omitRequestFrame) {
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
    deletedPrograms,
    getCurrentProgram: () => currentProgram,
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
    assert.equal(rafQueue.length, 1, "RAF loop must continue scheduling after uploadCameraTexture throws");

    // Throw on audio upload during next RAF tick -> must NOT halt RAF loop
    setThrowOnCameraTexImage(false);
    setThrowOnAudioTexSubImage(true);
    rafQueue.shift()(performance.now() + 100);
    assert.equal(rafQueue.length, 1, "RAF loop must continue scheduling after uploadAudioTexture throws");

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
    initialSettings: { reducedMotion: false, audio: { reactive: true, gain: 1.0, reactivity: 1.0 } },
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
  assert.ok(reducedTime < normalTime * 0.3, "Visual u_time must be scaled by 0.22x under reducedMotion");

  const normalAudio = envNormal.uniformValues.get("u_audio");
  const reducedAudio = envReduced.uniformValues.get("u_audio");
  assert.deepEqual(
    reducedAudio,
    normalAudio,
    "Audio envelope DSP must advance with rawDt so reducedMotion does not sluggishly damp audio reactivity"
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
  assert.equal(readerCalls, callsBeforeOff, "audioReader must not be called when audio.reactive === false");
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
    "Mid-call FPS increase must apply new frameRate constraint or drive requestFrame() pacing"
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

  const validGlsl = "#version 300 es\nprecision highp float;\nuniform float u_time;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(sin(u_time),0.0,1.0,1.0);}";
  const okRes = engine.setCustomShader(validGlsl);
  assert.equal(okRes.ok, true);
  assert.equal(engine.getCustomShader(), validGlsl);
  assert.equal(env.deletedPrograms.length, 1, "Previous custom program should be deleted after successful swap");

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
