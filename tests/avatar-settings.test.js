import assert from "node:assert/strict";
import {
  AVATAR_SETTINGS_VERSION,
  DEFAULT_AVATAR_SETTINGS,
  mergeAvatarSettings,
  parseAvatarSettings,
  resolveAvatarDimensions,
  sanitizeAvatarSettings,
  serializeAvatarSettings,
} from "../src/avatar-settings.js";

Deno.test("DEFAULT_AVATAR_SETTINGS uses privacy-safe Voice Orb defaults", () => {
  assert.equal(DEFAULT_AVATAR_SETTINGS.version, AVATAR_SETTINGS_VERSION);
  assert.equal(DEFAULT_AVATAR_SETTINGS.enabled, true);
  assert.equal(DEFAULT_AVATAR_SETTINGS.shader, "voice");
  assert.equal(DEFAULT_AVATAR_SETTINGS.resolution, "720p");
  assert.equal(DEFAULT_AVATAR_SETTINGS.fps, 30);
  assert.equal(DEFAULT_AVATAR_SETTINGS.camera.enabled, false);
  assert.equal(DEFAULT_AVATAR_SETTINGS.camera.blur, true);
  assert.equal(DEFAULT_AVATAR_SETTINGS.audio.mode, "passthrough");
});

Deno.test("sanitizeAvatarSettings clamps out-of-range values and replaces invalid enums", () => {
  const s = sanitizeAvatarSettings({
    enabled: "yes",
    interceptMode: "invalid-mode",
    shader: "mandelbulb",
    resolution: "4k",
    fps: 45,
    reducedMotion: true,
    voice: { fluid: 99, glow: -5, palette: 42 },
    singularity: { spin: 0.01, gravity: 9.0, palette: -3 },
    camera: { enabled: true, blur: false, mirror: false, blendMode: 99, opacity: 4.5 },
    audio: { reactive: false, mode: "robot", gain: 100, reactivity: -1 },
  });

  assert.equal(s.enabled, true);
  assert.equal(s.interceptMode, "replace");
  assert.equal(s.shader, "voice");
  assert.equal(s.resolution, "720p");
  assert.equal(s.fps, 30);
  assert.equal(s.reducedMotion, true);
  assert.equal(s.voice.fluid, 2.0);
  assert.equal(s.voice.glow, 0.3);
  assert.equal(s.voice.palette, 3);
  assert.equal(s.singularity.spin, 0.2);
  assert.equal(s.singularity.gravity, 1.8);
  assert.equal(s.singularity.palette, 0);
  assert.equal(s.camera.enabled, true);
  assert.equal(s.camera.blur, false);
  assert.equal(s.camera.mirror, false);
  assert.equal(s.camera.blendMode, 4);
  assert.equal(s.camera.opacity, 1);
  assert.equal(s.audio.reactive, false);
  assert.equal(s.audio.mode, "passthrough");
  assert.equal(s.audio.gain, 3.0);
  assert.equal(s.audio.reactivity, 0.0);
});

Deno.test("mergeAvatarSettings merges nested sub-objects without clobbering siblings", () => {
  const merged = mergeAvatarSettings(DEFAULT_AVATAR_SETTINGS, {
    shader: "singularity",
    singularity: { spin: 1.8 },
    camera: { enabled: true },
  });

  assert.equal(merged.shader, "singularity");
  assert.equal(merged.singularity.spin, 1.8);
  assert.equal(merged.singularity.gravity, DEFAULT_AVATAR_SETTINGS.singularity.gravity);
  assert.equal(merged.camera.enabled, true);
  assert.equal(merged.camera.blur, true);
  assert.equal(merged.voice.fluid, DEFAULT_AVATAR_SETTINGS.voice.fluid);
});

Deno.test("resolveAvatarDimensions returns expected presets and falls back to 720p", () => {
  assert.deepEqual(resolveAvatarDimensions("720p"), { width: 1280, height: 720 });
  assert.deepEqual(resolveAvatarDimensions("480p"), { width: 854, height: 480 });
  assert.deepEqual(resolveAvatarDimensions("360p"), { width: 640, height: 360 });
  assert.deepEqual(resolveAvatarDimensions("unknown"), { width: 1280, height: 720 });
});

Deno.test("serializeAvatarSettings and parseAvatarSettings roundtrip cleanly and reject bad JSON", () => {
  const custom = mergeAvatarSettings(DEFAULT_AVATAR_SETTINGS, {
    shader: "singularity",
    fps: 60,
    audio: { mode: "studio", gain: 1.8 },
  });
  const json = serializeAvatarSettings(custom);
  const parsed = parseAvatarSettings(json);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.deepEqual(parsed.settings, custom);
  }

  assert.equal(parseAvatarSettings("").ok, false);
  assert.equal(parseAvatarSettings("{not json").ok, false);
  assert.equal(parseAvatarSettings("[1, 2, 3]").ok, false);
});

Deno.test("DEFAULT_AVATAR_SETTINGS and sanitizeAvatarSettings preserve optional camera.deviceId and audio.deviceId strings", () => {
  assert.equal(DEFAULT_AVATAR_SETTINGS.camera.deviceId, "");
  assert.equal(DEFAULT_AVATAR_SETTINGS.audio.deviceId, "");

  const sanitized = sanitizeAvatarSettings({
    camera: { deviceId: "  cam-usb-4k  " },
    audio: { deviceId: "  mic-scarlett  " },
  });
  assert.equal(sanitized.camera.deviceId, "cam-usb-4k");
  assert.equal(sanitized.audio.deviceId, "mic-scarlett");

  const invalid = sanitizeAvatarSettings({
    camera: { deviceId: 123 },
    audio: { deviceId: null },
  });
  assert.equal(invalid.camera.deviceId, "");
  assert.equal(invalid.audio.deviceId, "");

  const parsed = parseAvatarSettings(serializeAvatarSettings(sanitized));
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.settings.camera.deviceId, "cam-usb-4k");
    assert.equal(parsed.settings.audio.deviceId, "mic-scarlett");
  }
});

Deno.test("sanitizeAvatarSettings supports custom shader mode, caps prompt/title, and excludes API keys from JSON export/import", () => {
  const longPrompt = "  " + "p".repeat(600) + "  ";
  const longTitle = "  " + "t".repeat(120) + "  ";
  const s = sanitizeAvatarSettings({
    shader: "custom",
    custom: { prompt: longPrompt, title: longTitle, updatedAt: 12345.9 },
    apiKey: "secret-should-not-stick",
    llmConfig: { apiKey: "secret" },
  });

  assert.equal(s.shader, "custom");
  assert.equal(s.custom.prompt.length, 500);
  assert.equal(s.custom.title.length, 80);
  assert.equal(s.custom.updatedAt, 12345);
  assert.equal("apiKey" in s, false);
  assert.equal("llmConfig" in s, false);

  const merged = mergeAvatarSettings(s, { custom: { title: "Neon Fox" } });
  assert.equal(merged.custom.prompt.length, 500);
  assert.equal(merged.custom.title, "Neon Fox");

  const validGlsl = "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main() { fragColor = vec4(1.0); }";
  const exported = serializeAvatarSettings(merged, { customGlsl: validGlsl });
  assert.equal(exported.includes("secret-should-not-stick"), false);
  const imported = parseAvatarSettings(exported);
  assert.equal(imported.ok, true);
  if (imported.ok) {
    assert.equal(imported.settings.shader, "custom");
    assert.match(imported.customGlsl ?? "", /^#version 300 es/);
  }

  const badImport = parseAvatarSettings(JSON.stringify({ shader: "custom", customGlsl: "not valid glsl" }));
  assert.equal(badImport.ok, false);
});
