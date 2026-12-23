import { clamp01 } from "./audio-analysis.js";

/**
 * Supported GPU blend modes for compositing the active shader layer over the
 * optional live camera feed.
 * @type {Readonly<{ SCREEN: 0, ADDITIVE: 1, LUMA_KEY: 2, NORMAL: 3, OVERLAY: 4 }>}
 */
export const CAMERA_BLEND_MODES = Object.freeze({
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
export const DEFAULT_VIDEO_CONSTRAINTS = Object.freeze({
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
export function initCameraTexture(gl) {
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
export function uploadCameraTexture(gl, tex, video, generateMipmap = false) {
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
export function ensureCameraTextureMipmaps(gl, tex) {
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
export function clearCameraTexture(gl, tex) {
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
export function createShaderLayerTarget(gl, width, height, textureUnit = gl.TEXTURE2) {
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
export function resizeShaderLayerTarget(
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
export function computeFrameCameraUniforms({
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
