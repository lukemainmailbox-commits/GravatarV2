const ROOT_URL = new URL("../", import.meta.url);

/**
 * Ordered module dependency graph for `extension/page-bridge.js`.
 * @type {readonly string[]}
 */
const PAGE_BRIDGE_GRAPH = [
  "src/audio-analysis.js",
  "src/audio-gpu.js",
  "src/camera-gpu.js",
  "src/shaders/avatar-shaders.js",
  "src/shaders/custom-shader-validator.js",
  "src/avatar-settings.js",
  "src/avatar-audio-pipeline.js",
  "src/avatar-engine.js",
  "src/avatar-media-bridge.js",
  "src/extension/page-bridge-entry.js",
];

/**
 * ES modules copied into `extension/lib/` for `popup.js` and `background.js`.
 * @type {readonly [string, string][]}
 */
const LIB_FILES = [
  ["src/audio-analysis.js", "extension/lib/audio-analysis.js"],
  ["src/audio-capture.js", "extension/lib/audio-capture.js"],
  ["src/audio-gpu.js", "extension/lib/audio-gpu.js"],
  ["src/camera-capture.js", "extension/lib/camera-capture.js"],
  ["src/camera-gpu.js", "extension/lib/camera-gpu.js"],
  ["src/shaders/avatar-shaders.js", "extension/lib/shaders/avatar-shaders.js"],
  ["src/shaders/custom-shader-validator.js", "extension/lib/shaders/custom-shader-validator.js"],
  ["src/llm/shader-prompt.js", "extension/lib/llm/shader-prompt.js"],
  ["src/llm/shader-llm-client.js", "extension/lib/llm/shader-llm-client.js"],
  ["src/avatar-settings.js", "extension/lib/avatar-settings.js"],
  ["src/avatar-audio-pipeline.js", "extension/lib/avatar-audio-pipeline.js"],
  ["src/avatar-engine.js", "extension/lib/avatar-engine.js"],
  ["src/extension/webext-api.js", "extension/lib/extension/webext-api.js"],
  ["src/custom-shader-panel.js", "extension/lib/custom-shader-panel.js"],
  ["src/extension/popup-controller.js", "extension/lib/extension/popup-controller.js"],
];

/**
 * Resolves a workspace-relative path to a `URL`.
 * @param {string} relPath
 * @returns {URL}
 */
function wsUrl(relPath) {
  return new URL(relPath, ROOT_URL);
}

/**
 * Resolves a relative import specifier from `fromModulePath` to a canonical
 * workspace-relative path (e.g. `"src/audio-analysis.js"`).
 *
 * @param {string} fromModulePath
 * @param {string} specifier
 * @returns {string}
 */
function resolveModuleImport(fromModulePath, specifier) {
  const fromDirParts = fromModulePath.split("/").slice(0, -1);
  const specParts = specifier.split("/");
  const stack = [...fromDirParts];
  for (const part of specParts) {
    if (part === "." || part === "") continue;
    if (part === "..") stack.pop();
    else stack.push(part);
  }
  return stack.join("/");
}

/**
 * Computes a deterministic JS identifier for a module path.
 * @param {string} modulePath
 * @returns {string}
 */
function modVarName(modulePath) {
  return "__mod_" + modulePath.replace(/[^a-zA-Z0-9]/g, "_");
}

/**
 * Masks comments and string/template literals with spaces while preserving
 * line structure so top-level `import` / `export` scanning never inspects
 * GLSL shader strings or comments.
 *
 * @param {string} source
 * @returns {string}
 */
function maskNonCode(source) {
  const chars = source.split("");
  let i = 0;
  const n = chars.length;

  while (i < n) {
    const ch = chars[i];
    const next = chars[i + 1];

    // Line comment
    if (ch === "/" && next === "/") {
      chars[i] = " ";
      chars[i + 1] = " ";
      i += 2;
      while (i < n && chars[i] !== "\n") {
        chars[i] = " ";
        i++;
      }
      continue;
    }

    // Block comment
    if (ch === "/" && next === "*") {
      chars[i] = " ";
      chars[i + 1] = " ";
      i += 2;
      while (i < n && !(chars[i] === "*" && chars[i + 1] === "/")) {
        if (chars[i] !== "\n") chars[i] = " ";
        i++;
      }
      if (i < n) {
        chars[i] = " ";
        chars[i + 1] = " ";
        i += 2;
      }
      continue;
    }

    // Single/double/template strings
    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      i++;
      while (i < n) {
        if (chars[i] === "\\") {
          chars[i] = " ";
          if (i + 1 < n && chars[i + 1] !== "\n") chars[i + 1] = " ";
          i += 2;
          continue;
        }
        if (chars[i] === quote) {
          i++;
          break;
        }
        if (chars[i] !== "\n") chars[i] = " ";
        i++;
      }
      continue;
    }

    i++;
  }

  return chars.join("");
}

/**
 * Transforms an ES module source string into a scoped IIFE returning its exports.
 *
 * @param {string} modulePath
 * @param {string} source
 * @param {Map<string, string>} moduleVars
 * @returns {string}
 */
function transformModuleToIIFE(modulePath, source, moduleVars) {
  const masked = maskNonCode(source);
  /** @type {Array<{ start: number, end: number, replacement: string }>} */
  const edits = [];
  /** @type {string[]} */
  const exportedEntries = [];

  // 1. Rewrite top-level `import { ... } from "...";`
  const importRe = /^import\s*\{([\s\S]*?)\}\s*from\s*["']([^"']+)["']\s*;?/gm;
  let m;
  while ((m = importRe.exec(masked)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    const rawClause = source.slice(start, end);
    const clauseMatch = rawClause.match(/^import\s*\{([\s\S]*?)\}\s*from\s*["']([^"']+)["']\s*;?/);
    if (!clauseMatch) continue;
    const resolved = resolveModuleImport(modulePath, clauseMatch[2]);
    const targetVar = moduleVars.get(resolved);
    if (!targetVar) {
      throw new Error(`Unresolved module import "${clauseMatch[2]}" in ${modulePath}`);
    }
    const specifiers = clauseMatch[1]
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => s.replace(/\s+as\s+/g, ": "));
    edits.push({
      start,
      end,
      replacement: `const { ${specifiers.join(", ")} } = ${targetVar};`,
    });
  }

  // 2. Strip top-level `export const|let|var|function|async function`
  const exportDeclRe =
    /^export\s+(?=(?:const|let|var|async\s+function|function)\s+([A-Za-z_$][\w$]*))/gm;
  while ((m = exportDeclRe.exec(masked)) !== null) {
    const start = m.index;
    const exportPrefixLen = m[0].length;
    const name = m[1];
    exportedEntries.push(name);
    edits.push({
      start,
      end: start + exportPrefixLen,
      replacement: "",
    });
  }

  // 3. Handle `export { a, b as c };` if present
  const exportListRe = /^export\s*\{([\s\S]*?)\}\s*;?/gm;
  while ((m = exportListRe.exec(masked)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    const rawList = source.slice(start, end);
    const inner = rawList.match(/^export\s*\{([\s\S]*?)\}/)?.[1] ?? "";
    for (const item of inner.split(",").map((s) => s.trim()).filter(Boolean)) {
      const asMatch = item.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/);
      if (asMatch) {
        exportedEntries.push(`${asMatch[2]}: ${asMatch[1]}`);
      } else {
        exportedEntries.push(item);
      }
    }
    edits.push({
      start,
      end,
      replacement: "",
    });
  }

  // Apply edits in reverse offset order
  edits.sort((a, b) => b.start - a.start);
  let transformed = source;
  for (const edit of edits) {
    transformed = transformed.slice(0, edit.start) + edit.replacement + transformed.slice(edit.end);
  }

  const varName = moduleVars.get(modulePath);
  return [
    `  // --- ${modulePath} ---`,
    `  const ${varName} = (() => {`,
    transformed,
    `  return { ${exportedEntries.join(", ")} };`,
    `  })();`,
  ].join("\n");
}

/**
 * Builds the complete `extension/page-bridge.js` IIFE bundle and checks syntax.
 * @returns {Promise<string>}
 */
export async function buildPageBridgeBundle() {
  const moduleVars = new Map(PAGE_BRIDGE_GRAPH.map((p) => [p, modVarName(p)]));
  const chunks = [];
  for (const modPath of PAGE_BRIDGE_GRAPH) {
    const src = await Deno.readTextFile(wsUrl(modPath));
    chunks.push(transformModuleToIIFE(modPath, src, moduleVars));
  }

  const bundle = [
    "// GENERATED FILE — DO NOT EDIT DIRECTLY.",
    "// Built by scripts/build-extension.js from src/ modules.",
    "(() => {",
    '  "use strict";',
    ...chunks,
    "})();",
    "",
  ].join("\n");

  // Validate syntax at build time
  new Function(bundle);
  return bundle;
}

// --- Pure JS PNG Icon Generator ---

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

/**
 * Computes IEEE 802.3 CRC32 over `bytes`.
 * @param {Uint8Array} bytes
 * @returns {number}
 */
export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Builds a PNG chunk `[length][type][data][crc]`.
 * @param {string} type
 * @param {Uint8Array} data
 * @returns {Uint8Array}
 */
export function pngChunk(type, data) {
  const typeBytes = new TextEncoder().encode(type);
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length, false);
  out.set(typeBytes, 4);
  out.set(data, 8);
  const crcInput = out.subarray(4, 8 + data.length);
  view.setUint32(8 + data.length, crc32(crcInput), false);
  return out;
}

/**
 * Compresses raw bytes into a zlib-wrapped deflate stream via `CompressionStream`.
 * @param {Uint8Array} raw
 * @returns {Promise<Uint8Array>}
 */
export async function deflateZlib(raw) {
  const cs = new CompressionStream("deflate");
  const writer = cs.writable.getWriter();
  const readPromise = new Response(cs.readable).arrayBuffer();
  await writer.write(new Uint8Array(raw));
  await writer.close();
  const buf = await readPromise;
  return new Uint8Array(buf);
}

/**
 * Renders a cosmic cyan/violet glowing orb PNG icon at `size x size`.
 * @param {number} size
 * @returns {Promise<Uint8Array>}
 */
/**
 * Encodes an RGBA or RGB pixel buffer (`colorType = 6` for RGBA, `2` for opaque 24-bit RGB)
 * into a standard PNG byte array.
 *
 * @param {number} width
 * @param {number} height
 * @param {Uint8Array} rawScanlines - Scanlines (`height * (1 + width * channels)`), each row prefixed with filter byte `0`.
 * @param {2 | 6} [colorType=6]
 * @returns {Promise<Uint8Array>}
 */
export async function encodePng(width, height, rawScanlines, colorType = 6) {
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = colorType;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = await deflateZlib(rawScanlines);
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const cIHDR = pngChunk("IHDR", ihdr);
  const cIDAT = pngChunk("IDAT", compressed);
  const cIEND = pngChunk("IEND", new Uint8Array(0));

  const png = new Uint8Array(sig.length + cIHDR.length + cIDAT.length + cIEND.length);
  let offset = 0;
  for (const part of [sig, cIHDR, cIDAT, cIEND]) {
    png.set(part, offset);
    offset += part.length;
  }
  return png;
}

/**
 * Renders a cosmic cyan/violet glowing orb PNG icon at `size x size`.
 * Uses Chrome Web Store `12.5%` (16px) transparent outer margin on `128x128`
 * and a crisp `6%` margin on `16`/`32`/`48` toolbar icons.
 *
 * @param {number} size
 * @returns {Promise<Uint8Array>}
 */
export async function generateOrbIconPng(size) {
  const stride = size * 4 + 1;
  const raw = new Uint8Array(stride * size);
  const paddingFraction = size >= 128 ? 0.125 : 0.06;
  const artHalf = size * (0.5 - paddingFraction);
  const center = size * 0.5;
  const cornerR = artHalf * 0.44;

  for (let y = 0; y < size; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter type 0
    for (let x = 0; x < size; x++) {
      // Signed distance to rounded icon square inside CWS safe padding
      const dx = Math.abs(x + 0.5 - center) - (artHalf - cornerR);
      const dy = Math.abs(y + 0.5 - center) - (artHalf - cornerR);
      const boxDist = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) -
        cornerR;
      const alpha = Math.max(0, Math.min(1, 0.5 - boxDist));

      const nx = (x + 0.5 - center) / artHalf;
      const ny = (y + 0.5 - center) / artHalf;
      const r = Math.hypot(nx, ny);

      // Deep space background (#0b0d12)
      let red = 11;
      let green = 13;
      let blue = 18;

      // Outer cosmic violet/cyan aura
      const aura = Math.exp(-3.4 * r * r);
      red += 36 * aura;
      green += 140 * aura;
      blue += 220 * aura;

      // Luminous inner Voice Orb / Singularity ring
      const orbMask = Math.max(0, Math.min(1, (0.56 - r) * 6.0));
      const ring = Math.exp(-38.0 * (r - 0.62) * (r - 0.62));
      const rim = Math.max(0, 1 - r / 0.56);
      const spec = Math.exp(-18.0 * ((nx + 0.18) ** 2 + (ny + 0.20) ** 2));

      red += orbMask * (30 + 95 * (1 - rim) + 180 * spec) + ring * 145;
      green += orbMask * (155 + 80 * rim + 120 * spec) + ring * 215;
      blue += orbMask * (245 + 10 * rim) + ring * 255;

      const idx = rowStart + 1 + x * 4;
      raw[idx] = Math.max(0, Math.min(255, Math.round(red)));
      raw[idx + 1] = Math.max(0, Math.min(255, Math.round(green)));
      raw[idx + 2] = Math.max(0, Math.min(255, Math.round(blue)));
      raw[idx + 3] = Math.max(0, Math.min(255, Math.round(alpha * 255)));
    }
  }

  return await encodePng(size, size, raw, 6);
}

/**
 * Executes the full extension build: bundle `page-bridge.js`, sync `lib/`, and
 * write `icons/*.png`.
 * @returns {Promise<void>}
 */
export async function buildExtension() {
  await Deno.mkdir(wsUrl("extension/lib/shaders"), { recursive: true });
  await Deno.mkdir(wsUrl("extension/lib/llm"), { recursive: true });
  await Deno.mkdir(wsUrl("extension/lib/extension"), { recursive: true });
  await Deno.mkdir(wsUrl("extension/icons"), { recursive: true });

  // 1. Bundle MAIN-world bridge
  const bundle = await buildPageBridgeBundle();
  await Deno.writeTextFile(wsUrl("extension/page-bridge.js"), bundle);

  // 2. Sync ES modules into extension/lib/
  for (const [srcRel, dstRel] of LIB_FILES) {
    const content = await Deno.readTextFile(wsUrl(srcRel));
    await Deno.writeTextFile(wsUrl(dstRel), content);
  }

  // 3. Generate PNG icons (16, 32, 48, 128)
  for (const size of [16, 32, 48, 128]) {
    const png = await generateOrbIconPng(size);
    await Deno.writeFile(wsUrl(`extension/icons/icon-${size}.png`), png);
  }

  console.log(
    `Built extension/page-bridge.js (${bundle.length} bytes), synced ${LIB_FILES.length} lib modules, and generated 4 PNG icons.`,
  );
}

if (import.meta.main) {
  await buildExtension();
}
