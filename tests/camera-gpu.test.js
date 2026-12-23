import assert from "node:assert/strict";
import {
  CAMERA_BLEND_MODES,
  clearCameraTexture,
  computeFrameCameraUniforms,
  createShaderLayerTarget,
  ensureCameraTextureMipmaps,
  initCameraTexture,
  resizeShaderLayerTarget,
  uploadCameraTexture,
} from "../src/camera-gpu.js";

function createMockGL() {
  const calls = [];
  let texCounter = 0;
  let fboCounter = 0;
  const gl = {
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
    UNPACK_FLIP_Y_WEBGL: 0x9240,
    RGBA: 0x1908,
    RGBA8: 0x8058,
    UNSIGNED_BYTE: 0x1401,
    FRAMEBUFFER: 0x8d40,
    COLOR_ATTACHMENT0: 0x8ce0,
    createTexture() {
      const t = { id: `tex-${++texCounter}` };
      calls.push({ fn: "createTexture", tex: t });
      return t;
    },
    createFramebuffer() {
      const f = { id: `fbo-${++fboCounter}` };
      calls.push({ fn: "createFramebuffer", fbo: f });
      return f;
    },
    activeTexture(unit) {
      calls.push({ fn: "activeTexture", unit });
    },
    bindTexture(target, tex) {
      calls.push({ fn: "bindTexture", target, tex });
    },
    bindFramebuffer(target, fbo) {
      calls.push({ fn: "bindFramebuffer", target, fbo });
    },
    framebufferTexture2D(...args) {
      calls.push({ fn: "framebufferTexture2D", args });
    },
    pixelStorei(pname, param) {
      calls.push({ fn: "pixelStorei", pname, param });
    },
    texParameteri(target, pname, param) {
      calls.push({ fn: "texParameteri", target, pname, param });
    },
    texImage2D(...args) {
      calls.push({ fn: "texImage2D", args });
    },
    generateMipmap(target) {
      calls.push({ fn: "generateMipmap", target });
    },
  };
  return { gl, calls };
}

Deno.test("initCameraTexture allocates a 1x1 RGBA texture on TEXTURE1 without mutating UNPACK_FLIP_Y_WEBGL", () => {
  const { gl, calls } = createMockGL();
  const tex = initCameraTexture(gl);
  assert.ok(tex !== null);

  assert.ok(calls.some((c) => c.fn === "activeTexture" && c.unit === gl.TEXTURE1));
  assert.ok(
    calls.some((c) =>
      c.fn === "texParameteri" && c.pname === gl.TEXTURE_WRAP_S && c.param === gl.CLAMP_TO_EDGE
    ),
  );
  assert.ok(
    calls.some((c) =>
      c.fn === "texParameteri" && c.pname === gl.TEXTURE_WRAP_T && c.param === gl.CLAMP_TO_EDGE
    ),
  );
  assert.ok(
    calls.some((c) =>
      c.fn === "texParameteri" && c.pname === gl.TEXTURE_MIN_FILTER && c.param === gl.LINEAR
    ),
  );
  assert.ok(
    calls.some((c) =>
      c.fn === "texParameteri" && c.pname === gl.TEXTURE_MAG_FILTER && c.param === gl.LINEAR
    ),
  );
  assert.ok(
    !calls.some((c) => c.fn === "pixelStorei" && c.pname === gl.UNPACK_FLIP_Y_WEBGL),
    "must not mutate global UNPACK_FLIP_Y_WEBGL state (would flip audio texture rows)",
  );

  const imgCall = calls.find((c) => c.fn === "texImage2D");
  assert.ok(imgCall);
  assert.equal(imgCall.args[3], 1);
  assert.equal(imgCall.args[4], 1);
});

Deno.test("uploadCameraTexture skips unready video elements and uploads ready frames to TEXTURE1", () => {
  const { gl, calls } = createMockGL();
  const fakeTex = { id: "cam-tex" };

  assert.equal(uploadCameraTexture(gl, fakeTex, null), false);
  assert.equal(
    uploadCameraTexture(gl, fakeTex, { readyState: 1, videoWidth: 1280, videoHeight: 720 }),
    false,
  );
  assert.equal(
    uploadCameraTexture(gl, fakeTex, { readyState: 4, videoWidth: 0, videoHeight: 0 }),
    false,
  );
  assert.equal(calls.length, 0);

  const readyVideo = { readyState: 4, videoWidth: 1280, videoHeight: 720 };
  assert.equal(uploadCameraTexture(gl, fakeTex, readyVideo), true);
  assert.ok(calls.some((c) => c.fn === "activeTexture" && c.unit === gl.TEXTURE1));
  assert.ok(calls.some((c) => c.fn === "bindTexture" && c.tex === fakeTex));

  const imgCall = calls.find((c) => c.fn === "texImage2D");
  assert.ok(imgCall);
  assert.deepEqual(imgCall.args, [
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    readyVideo,
  ]);
  assert.ok(
    !calls.some((c) => c.fn === "generateMipmap"),
    "must skip generateMipmap when blur is off",
  );
  assert.ok(
    calls.some((c) =>
      c.fn === "texParameteri" && c.pname === gl.TEXTURE_MIN_FILTER && c.param === gl.LINEAR
    ),
    "must use LINEAR min filter when blur is off",
  );

  // With generateMipmap=true (Blur Camera enabled), switches to trilinear filtering and generates mipmaps
  const beforeBlur = calls.length;
  assert.equal(uploadCameraTexture(gl, fakeTex, readyVideo, true), true);
  const blurCalls = calls.slice(beforeBlur);
  assert.ok(
    blurCalls.some(
      (c) =>
        c.fn === "texParameteri" && c.pname === gl.TEXTURE_MIN_FILTER &&
        c.param === gl.LINEAR_MIPMAP_LINEAR,
    ),
    "must switch to LINEAR_MIPMAP_LINEAR when blur mipmaps are requested",
  );
  assert.ok(
    blurCalls.some((c) => c.fn === "generateMipmap" && c.target === gl.TEXTURE_2D),
    "must call generateMipmap(TEXTURE_2D) when blur is enabled",
  );
});

Deno.test("createShaderLayerTarget and resizeShaderLayerTarget manage offscreen RGBA8 framebuffer on TEXTURE2", () => {
  const { gl, calls } = createMockGL();
  const target = createShaderLayerTarget(gl, 800, 600);

  assert.equal(target.width, 800);
  assert.equal(target.height, 600);
  assert.ok(target.fbo !== null);
  assert.ok(target.texture !== null);

  const attachCall = calls.find((c) => c.fn === "framebufferTexture2D");
  assert.ok(attachCall);
  assert.deepEqual(attachCall.args, [
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    target.texture,
    0,
  ]);

  // Leaves default framebuffer bound after creation
  const fboBinds = calls.filter((c) => c.fn === "bindFramebuffer");
  assert.equal(fboBinds[fboBinds.length - 1].fbo, null);

  // Same dimensions -> no-op
  const countBefore = calls.length;
  assert.equal(resizeShaderLayerTarget(gl, target, 800, 600), false);
  assert.equal(calls.length, countBefore);

  // New dimensions (e.g. fullscreen) -> reallocates RGBA8 texture
  assert.equal(resizeShaderLayerTarget(gl, target, 1920, 1080), true);
  assert.equal(target.width, 1920);
  assert.equal(target.height, 1080);

  const resizeImg = calls.slice(countBefore).find((c) => c.fn === "texImage2D");
  assert.ok(resizeImg);
  assert.equal(resizeImg.args[2], gl.RGBA8);
  assert.equal(resizeImg.args[3], 1920);
  assert.equal(resizeImg.args[4], 1080);
});

Deno.test("computeFrameCameraUniforms gates camera layering cleanly and clamps settings", () => {
  // Camera off -> inactive even if shader toggle is on
  const off = computeFrameCameraUniforms({
    cameraActive: false,
    shaderCameraEnabled: true,
    hasFrame: true,
    opacity: 0.75,
    blendMode: CAMERA_BLEND_MODES.SCREEN,
    mirror: true,
    videoWidth: 1280,
    videoHeight: 720,
  });
  assert.equal(off.active, false);
  assert.equal(off.cameraActive, 0.0);

  // Per-shader camera toggle opted out -> inactive even when camera stream is live
  const optedOut = computeFrameCameraUniforms({
    cameraActive: true,
    shaderCameraEnabled: false,
    hasFrame: true,
    opacity: 0.8,
    blendMode: CAMERA_BLEND_MODES.LUMA_KEY,
    mirror: false,
    videoWidth: 1280,
    videoHeight: 720,
  });
  assert.equal(optedOut.active, false);
  assert.equal(optedOut.cameraActive, 0.0);

  // Waiting for first decoded frame -> inactive until hasFrame is true
  const warmingUp = computeFrameCameraUniforms({
    cameraActive: true,
    shaderCameraEnabled: true,
    hasFrame: false,
    videoWidth: 0,
    videoHeight: 0,
  });
  assert.equal(warmingUp.active, false);
  assert.deepEqual(warmingUp.videoResolution, [1, 1]);

  // Active with out-of-range inputs -> clamped safely
  const live = computeFrameCameraUniforms({
    cameraActive: true,
    shaderCameraEnabled: true,
    hasFrame: true,
    opacity: 1.5,
    blendMode: 99,
    mirror: true,
    blur: true,
    videoWidth: 1920,
    videoHeight: 1080,
  });
  assert.equal(live.active, true);
  assert.equal(live.cameraActive, 1.0);
  assert.equal(live.opacity, 1.0);
  assert.equal(live.blendMode, CAMERA_BLEND_MODES.OVERLAY);
  assert.equal(live.mirror, 1.0);
  assert.equal(live.blur, 1.0);
  assert.deepEqual(live.videoResolution, [1920, 1080]);

  // Blur defaults to 0.0 when omitted and clamps numeric values
  assert.equal(off.blur, 0.0);
  const clampedBlur = computeFrameCameraUniforms({
    cameraActive: true,
    shaderCameraEnabled: true,
    hasFrame: true,
    blur: 2.5,
    videoWidth: 1280,
    videoHeight: 720,
  });
  assert.equal(clampedBlur.blur, 1.0);
});

Deno.test("createShaderLayerTarget and resizeShaderLayerTarget support explicit TEXTURE3 and reject invalid targets", () => {
  const { gl, calls } = createMockGL();
  const target = createShaderLayerTarget(gl, 640, 360, gl.TEXTURE3);
  assert.equal(target.textureUnit, gl.TEXTURE3);
  assert.ok(calls.some((c) => c.fn === "activeTexture" && c.unit === gl.TEXTURE3));

  const beforeResize = calls.length;
  assert.equal(resizeShaderLayerTarget(gl, target, 1280, 720), true);
  assert.ok(
    calls.slice(beforeResize).some((c) => c.fn === "activeTexture" && c.unit === gl.TEXTURE3),
  );

  assert.equal(resizeShaderLayerTarget(gl, null, 1280, 720), false);
  assert.equal(
    resizeShaderLayerTarget(gl, { texture: null, width: 10, height: 10 }, 20, 20),
    false,
  );
});

Deno.test("clearCameraTexture resets TEXTURE1 to a 1x1 black pixel and returns false when tex is null", () => {
  const { gl, calls } = createMockGL();
  assert.equal(clearCameraTexture(gl, null), false);
  assert.equal(calls.length, 0);

  const fakeTex = { id: "cam-tex" };
  assert.equal(clearCameraTexture(gl, fakeTex), true);
  assert.ok(calls.some((c) => c.fn === "activeTexture" && c.unit === gl.TEXTURE1));
  assert.ok(
    calls.some((c) =>
      c.fn === "texParameteri" && c.pname === gl.TEXTURE_MIN_FILTER && c.param === gl.LINEAR
    ),
  );
  const imgCall = calls.find((c) => c.fn === "texImage2D");
  assert.ok(imgCall);
  assert.equal(imgCall.args[3], 1);
  assert.equal(imgCall.args[4], 1);
  assert.deepEqual(Array.from(imgCall.args[8]), [0, 0, 0, 255]);
});

Deno.test("ensureCameraTextureMipmaps generates mipmaps on TEXTURE1 without texImage2D and handles invalid inputs", () => {
  const { gl, calls } = createMockGL();
  const fakeTex = { id: "cam-tex" };

  assert.equal(ensureCameraTextureMipmaps(gl, null), false);
  assert.equal(ensureCameraTextureMipmaps(gl, undefined), false);
  assert.equal(ensureCameraTextureMipmaps(null, fakeTex), false);
  assert.equal(
    ensureCameraTextureMipmaps({ ...gl, generateMipmap: undefined }, fakeTex),
    false,
  );
  assert.equal(calls.length, 0);

  assert.equal(ensureCameraTextureMipmaps(gl, fakeTex), true);
  assert.ok(calls.some((c) => c.fn === "activeTexture" && c.unit === gl.TEXTURE1));
  assert.ok(
    calls.some((c) => c.fn === "bindTexture" && c.target === gl.TEXTURE_2D && c.tex === fakeTex),
  );
  assert.ok(
    calls.some(
      (c) =>
        c.fn === "texParameteri" && c.pname === gl.TEXTURE_MIN_FILTER &&
        c.param === gl.LINEAR_MIPMAP_LINEAR,
    ),
  );
  assert.ok(calls.some((c) => c.fn === "generateMipmap" && c.target === gl.TEXTURE_2D));
  assert.equal(
    calls.some((c) => c.fn === "texImage2D"),
    false,
    "ensureCameraTextureMipmaps must not upload new pixels via texImage2D",
  );
});
