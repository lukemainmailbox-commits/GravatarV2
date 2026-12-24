/**
 * Maximum allowed UTF-8 byte length for custom avatar fragment shaders.
 * @type {number}
 */
export const MAX_CUSTOM_GLSL_BYTES = 24576;

/**
 * Maximum character length allowed for custom avatar prompt descriptions.
 * @type {number}
 */
export const MAX_CUSTOM_PROMPT_LENGTH = 500;

/**
 * Maximum character length allowed for stored custom avatar titles.
 * @type {number}
 */
export const MAX_CUSTOM_TITLE_LENGTH = 80;

/**
 * Uniform names permitted in custom WebGL2 GLSL ES 3.00 avatar shaders.
 * @type {readonly string[]}
 */
export const CUSTOM_SHADER_UNIFORMS = Object.freeze([
  "u_resolution",
  "u_time",
  "u_angles",
  "u_distance",
  "u_audio",
  "u_beatPulse",
  "u_audioActive",
  "u_audioReact",
  "u_audioTex",
  "u_cameraTex",
  "u_cameraActive",
  "u_cameraResolution",
  "u_cameraBlur",
  "u_cameraMirror",
  "u_cameraOpacity",
]);

/**
 * Extracts GLSL source from raw LLM text or markdown code fences.
 *
 * @param {unknown} rawText
 * @returns {string}
 */
export function extractGlslFromResponse(rawText) {
  if (typeof rawText !== "string") return "";
  const normalized = rawText.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
  if (!normalized) return "";

  const fenceRe = /```(?:glsl|frag|fragment|c)?[ \t]*\n([\s\S]*?)```/gi;
  /** @type {string[]} */
  const blocks = [];
  let match;
  while ((match = fenceRe.exec(normalized)) !== null) {
    const body = match[1].trim();
    if (body) blocks.push(body);
  }

  if (blocks.length > 0) {
    const withVersion = blocks.find((b) => /(?:^|\n)\s*#version\s+300\s+es\b/.test(b));
    if (withVersion) return withVersion;
    const withMain = blocks.find((b) => /\bvoid\s+main\s*\(/.test(b));
    if (withMain) return withMain;
    let largest = blocks[0];
    for (let i = 1; i < blocks.length; i++) {
      if (blocks[i].length > largest.length) largest = blocks[i];
    }
    return largest;
  }

  const versionIdx = normalized.search(/(?:^|\n)\s*#version\s+300\s+es\b/);
  if (versionIdx > 0) {
    return normalized.slice(versionIdx).trim();
  }

  return normalized;
}

/**
 * Strips GLSL comments while preserving line breaks.
 *
 * @param {string} source
 * @returns {{ ok: true, stripped: string } | { ok: false, error: string }}
 */
function stripGlslComments(source) {
  let out = "";
  let i = 0;
  const len = source.length;
  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < len && source[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      let closed = false;
      while (i < len) {
        if (source[i] === "*" && source[i + 1] === "/") {
          i += 2;
          closed = true;
          break;
        }
        if (source[i] === "\n") out += "\n";
        i++;
      }
      if (!closed) {
        return { ok: false, error: "Shader contains an unclosed block comment (/*)." };
      }
      continue;
    }
    out += ch;
    i++;
  }
  return { ok: true, stripped: out };
}

/**
 * Result returned by {@link validateCustomGlsl}.
 * @typedef {{ ok: true, glsl: string } | { ok: false, error: string }} CustomGlslValidationResult
 */

/**
 * Validates that candidate GLSL conforms to the WebGL2 GLSL ES 3.00 avatar contract.
 *
 * @param {unknown} rawSource
 * @returns {CustomGlslValidationResult}
 */
export function validateCustomGlsl(rawSource) {
  const glsl = extractGlslFromResponse(rawSource).trim();
  if (!glsl) {
    return { ok: false, error: "Custom shader GLSL is empty." };
  }

  const byteLen = new TextEncoder().encode(glsl).length;
  if (byteLen > MAX_CUSTOM_GLSL_BYTES) {
    return {
      ok: false,
      error: `Custom shader exceeds the ${MAX_CUSTOM_GLSL_BYTES}-byte limit (${byteLen} bytes).`,
    };
  }

  if (!/^#version\s+300\s+es\b/.test(glsl)) {
    return { ok: false, error: "Shader must start with #version 300 es on the first line." };
  }

  const commentResult = stripGlslComments(glsl);
  if (!commentResult.ok) {
    return commentResult;
  }
  const stripped = commentResult.stripped;

  if (/(?:^|\n)\s*#\s*extension\b/i.test(stripped)) {
    return { ok: false, error: "Shader #extension directives are not permitted." };
  }
  if (/\bdiscard\s*;/.test(stripped)) {
    return {
      ok: false,
      error:
        "Shader discard; statements are not permitted; write opaque fragColor = vec4(..., 1.0) instead.",
    };
  }
  if (
    /\bwhile\s*\(/.test(stripped) || /\bdo\s*\{/.test(stripped) ||
    /\bfor\s*\(\s*;\s*;\s*\)/.test(stripped)
  ) {
    return { ok: false, error: "Unbounded loops (while, do-while, or for(;;)) are not permitted." };
  }
  if (!/\bprecision\s+(?:highp|mediump|lowp)\s+float\s*;/.test(stripped)) {
    return {
      ok: false,
      error: "Shader must declare float precision (e.g., precision highp float;).",
    };
  }
  if (!/\bvoid\s+main\s*\(\s*(?:void\s*)?\)\s*\{/.test(stripped)) {
    return { ok: false, error: "Shader must define void main()." };
  }
  if (!/\bout\s+(?:(?:highp|mediump|lowp)\s+)?vec4\s+fragColor\s*;/.test(stripped)) {
    return { ok: false, error: "Shader must declare output variable: out vec4 fragColor;" };
  }

  let braces = 0;
  let parens = 0;
  let brackets = 0;
  for (let i = 0; i < stripped.length; i++) {
    const ch = stripped[i];
    if (ch === "{") braces++;
    else if (ch === "}") {
      braces--;
      if (braces < 0) return { ok: false, error: "Unmatched closing brace '}' in GLSL." };
    } else if (ch === "(") parens++;
    else if (ch === ")") {
      parens--;
      if (parens < 0) return { ok: false, error: "Unmatched closing parenthesis ')' in GLSL." };
    } else if (ch === "[") brackets++;
    else if (ch === "]") {
      brackets--;
      if (brackets < 0) return { ok: false, error: "Unmatched closing bracket ']' in GLSL." };
    }
  }
  if (braces !== 0) return { ok: false, error: "Unbalanced curly braces '{ }' in GLSL." };
  if (parens !== 0) return { ok: false, error: "Unbalanced parentheses '( )' in GLSL." };
  if (brackets !== 0) return { ok: false, error: "Unbalanced square brackets '[ ]' in GLSL." };

  return { ok: true, glsl };
}
