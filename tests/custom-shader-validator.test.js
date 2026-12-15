import assert from "node:assert/strict";
import { DEFAULT_CUSTOM_FRAGMENT_SHADER } from "../src/shaders/avatar-shaders.js";
import {
  MAX_CUSTOM_GLSL_BYTES,
  extractGlslFromResponse,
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
  }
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
    "#extension GL_OES_standard_derivatives : enable\nprecision highp float;"
  );
  assert.match(validateCustomGlsl(withExt).error ?? "", /#extension/);

  const withWhile = VALID_MINIMAL_SHADER.replace(
    "fragColor =",
    "while (true) {} fragColor ="
  );
  assert.match(validateCustomGlsl(withWhile).error ?? "", /Unbounded/);

  const withDoWhile = VALID_MINIMAL_SHADER.replace(
    "fragColor =",
    "do { break; } while (false); fragColor ="
  );
  assert.match(validateCustomGlsl(withDoWhile).error ?? "", /Unbounded/);

  const withForInfinite = VALID_MINIMAL_SHADER.replace(
    "fragColor =",
    "for (;;) { break; } fragColor ="
  );
  assert.match(validateCustomGlsl(withForInfinite).error ?? "", /Unbounded/);

  const unclosedComment = VALID_MINIMAL_SHADER + "\n/* unclosed";
  assert.match(validateCustomGlsl(unclosedComment).error ?? "", /unclosed/i);

  const badBraces = VALID_MINIMAL_SHADER + "\n}";
  assert.match(validateCustomGlsl(badBraces).error ?? "", /brace/i);

  const badParens = VALID_MINIMAL_SHADER.replace("vec2(1.0)", "vec2(1.0");
  assert.match(validateCustomGlsl(badParens).error ?? "", /paren/i);
});
