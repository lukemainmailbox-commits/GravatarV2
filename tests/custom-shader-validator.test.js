import assert from "node:assert/strict";
import { DEFAULT_CUSTOM_FRAGMENT_SHADER } from "../src/shaders/avatar-shaders.js";
import {
  CUSTOM_SHADER_UNIFORMS,
  extractGlslFromResponse,
  MAX_CUSTOM_GLSL_BYTES,
  validateCustomGlsl,
} from "../src/shaders/custom-shader-validator.js";

const VALID_MINIMAL_SHADER = `#version 300 es
precision highp float;
uniform vec2 u_resolution;
uniform float u_time;
out vec4 fragColor;
void main() {
  vec2 uv = gl_FragCoord.xy / max(u_resolution, vec2(1.0));
  fragColor = vec4(uv, 0.5 + 0.5 * sin(u_time), 1.0);
}
`;

Deno.test("DEFAULT_CUSTOM_FRAGMENT_SHADER passes validateCustomGlsl", () => {
  const res = validateCustomGlsl(DEFAULT_CUSTOM_FRAGMENT_SHADER);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.match(res.glsl, /^#version 300 es/);
    assert.match(res.glsl, /out vec4 fragColor;/);
    assert.match(res.glsl, /\bfloat\s+sdTriangle\s*\(/);
  }

  const uniformNames = Array.from(
    DEFAULT_CUSTOM_FRAGMENT_SHADER.matchAll(/uniform\s+\w+\s+(\w+)\s*;/g),
    (m) => m[1],
  );
  assert.deepEqual(uniformNames, [
    "u_resolution",
    "u_time",
    "u_audio",
    "u_beatPulse",
    "u_audioActive",
    "u_audioReact",
  ]);
  for (const name of uniformNames) {
    assert.ok(CUSTOM_SHADER_UNIFORMS.includes(name), `Unexpected uniform ${name}`);
  }

  const withoutVersion = DEFAULT_CUSTOM_FRAGMENT_SHADER.replace("#version 300 es\n", "");
  assert.equal(validateCustomGlsl(withoutVersion).ok, false);

  const withDiscard = DEFAULT_CUSTOM_FRAGMENT_SHADER.replace("fragColor =", "discard; fragColor =");
  assert.equal(validateCustomGlsl(withDiscard).ok, false);
});

Deno.test("extractGlslFromResponse extracts GLSL from markdown fences and strips surrounding prose", () => {
  const fenced = [
    "Here is your shader:",
    "```glsl",
    VALID_MINIMAL_SHADER.trim(),
    "```",
    "Enjoy!",
  ].join("\n");

  const extracted = extractGlslFromResponse(fenced);
  assert.match(extracted, /^#version 300 es/);
  assert.equal(validateCustomGlsl(fenced).ok, true);

  const plainFence = "```frag\n" + VALID_MINIMAL_SHADER.trim() + "\n```";
  assert.equal(validateCustomGlsl(plainFence).ok, true);

  const proseBeforeVersion = "Sure! Here it is:\n\n" + VALID_MINIMAL_SHADER;
  const res = validateCustomGlsl(proseBeforeVersion);
  assert.equal(res.ok, true);
});

Deno.test("validateCustomGlsl rejects empty, missing #version 300 es, missing precision/main/fragColor, and oversized GLSL", () => {
  assert.equal(validateCustomGlsl("").ok, false);
  assert.equal(validateCustomGlsl(null).ok, false);

  const noVersion = VALID_MINIMAL_SHADER.replace("#version 300 es\n", "");
  assert.match(validateCustomGlsl(noVersion).error ?? "", /#version 300 es/);

  const noPrecision = VALID_MINIMAL_SHADER.replace("precision highp float;\n", "");
  assert.match(validateCustomGlsl(noPrecision).error ?? "", /precision/);

  const noMain = VALID_MINIMAL_SHADER.replace("void main()", "void render()");
  assert.match(validateCustomGlsl(noMain).error ?? "", /void main/);

  const noFragColor = VALID_MINIMAL_SHADER.replace("out vec4 fragColor;", "out vec4 color;");
  assert.match(validateCustomGlsl(noFragColor).error ?? "", /fragColor/);

  const huge = VALID_MINIMAL_SHADER + "\n// " + "a".repeat(MAX_CUSTOM_GLSL_BYTES + 100);
  assert.match(validateCustomGlsl(huge).error ?? "", /limit/);
});

Deno.test("validateCustomGlsl rejects #extension, unbounded loops, unclosed comments, and unbalanced delimiters", () => {
  const withExt = VALID_MINIMAL_SHADER.replace(
    "precision highp float;",
    "#extension GL_OES_standard_derivatives : enable\nprecision highp float;",
  );
  assert.match(validateCustomGlsl(withExt).error ?? "", /#extension/);

  const withWhile = VALID_MINIMAL_SHADER.replace(
    "fragColor =",
    "while (true) {} fragColor =",
  );
  assert.match(validateCustomGlsl(withWhile).error ?? "", /Unbounded/);

  const withDoWhile = VALID_MINIMAL_SHADER.replace(
    "fragColor =",
    "do { break; } while (false); fragColor =",
  );
  assert.match(validateCustomGlsl(withDoWhile).error ?? "", /Unbounded/);

  const withForInfinite = VALID_MINIMAL_SHADER.replace(
    "fragColor =",
    "for (;;) { break; } fragColor =",
  );
  assert.match(validateCustomGlsl(withForInfinite).error ?? "", /Unbounded/);

  const unclosedComment = VALID_MINIMAL_SHADER + "\n/* unclosed";
  assert.match(validateCustomGlsl(unclosedComment).error ?? "", /unclosed/i);

  const badBraces = VALID_MINIMAL_SHADER + "\n}";
  assert.match(validateCustomGlsl(badBraces).error ?? "", /brace/i);

  const badParens = VALID_MINIMAL_SHADER.replace("vec2(1.0)", "vec2(1.0");
  assert.match(validateCustomGlsl(badParens).error ?? "", /paren/i);
});

Deno.test("CUSTOM_SHADER_UNIFORMS includes camera uniforms and camera-aware custom shaders pass validateCustomGlsl", () => {
  for (
    const name of [
      "u_cameraTex",
      "u_cameraActive",
      "u_cameraResolution",
      "u_cameraBlur",
      "u_cameraMirror",
      "u_cameraOpacity",
    ]
  ) {
    assert.ok(CUSTOM_SHADER_UNIFORMS.includes(name), `Missing ${name} in CUSTOM_SHADER_UNIFORMS`);
  }

  const cameraAwareShader = `#version 300 es
precision highp float;
uniform vec2 u_resolution;
uniform sampler2D u_cameraTex;
uniform float u_cameraActive;
uniform float u_cameraBlur;
uniform float u_cameraOpacity;
out vec4 fragColor;
void main() {
  vec2 uv = gl_FragCoord.xy / max(u_resolution, vec2(1.0));
  vec3 cam = texture(u_cameraTex, uv).rgb;
  vec3 col = mix(vec3(0.05, 0.1, 0.2), cam, u_cameraActive * u_cameraOpacity * (1.0 - 0.5 * u_cameraBlur));
  fragColor = vec4(col, 1.0);
}`;
  const res = validateCustomGlsl(cameraAwareShader);
  assert.equal(res.ok, true);
});

Deno.test("validateCustomGlsl rejects discard; statements while allowing comments and identifiers containing discard", () => {
  const withDiscard = VALID_MINIMAL_SHADER.replace(
    "fragColor =",
    "if (uv.x > 0.5) discard; fragColor =",
  );
  const resDiscard = validateCustomGlsl(withDiscard);
  assert.equal(resDiscard.ok, false);
  assert.match(resDiscard.error ?? "", /discard/i);
  assert.match(resDiscard.error ?? "", /fragColor\s*=\s*vec4\(\.\.\.,\s*1\.0\)/);

  const withSpacedDiscard = VALID_MINIMAL_SHADER.replace(
    "fragColor =",
    "if (uv.y > 0.5) discard ; fragColor =",
  );
  const resSpaced = validateCustomGlsl(withSpacedDiscard);
  assert.equal(resSpaced.ok, false);
  assert.match(resSpaced.error ?? "", /discard/i);

  const withLineComment = VALID_MINIMAL_SHADER.replace(
    "fragColor =",
    "// discard;\n  fragColor =",
  );
  assert.equal(validateCustomGlsl(withLineComment).ok, true);

  const withBlockComment = VALID_MINIMAL_SHADER.replace(
    "fragColor =",
    "/* discard; */ fragColor =",
  );
  assert.equal(validateCustomGlsl(withBlockComment).ok, true);

  const withIdentifier = VALID_MINIMAL_SHADER.replace(
    "fragColor =",
    "float discardThreshold = 0.1; fragColor =",
  );
  assert.equal(validateCustomGlsl(withIdentifier).ok, true);
});
