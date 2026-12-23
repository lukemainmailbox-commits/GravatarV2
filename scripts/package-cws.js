/**
 * @fileoverview Zero-dependency Chrome Web Store (CWS) release packager.
 * 1. Runs `buildExtension()` so `extension/` is up to date.
 * 2. Generates CWS-compliant store graphics in `store/assets/` (128x128 store
 *    icon + 24-bit opaque RGB promo tiles and 1280x800 screenshots).
 * 3. Runs an automated CWS Manifest V3 & security policy audit on `extension/`.
 * 4. Packages `extension/` into a deterministic ZIP archive at
 *    `dist/cws/shader-avatar-cws-v<version>.zip` with `manifest.json` at root.
 * 5. Writes SHA-256 release metadata to `dist/cws/release-manifest.json`.
 *
 * Usage:
 *   deno run --allow-read --allow-write scripts/package-cws.js
 */

import { buildExtension, crc32, encodePng } from "./build-extension.js";

const ROOT_URL = new URL("../", import.meta.url);

/**
 * Resolves a workspace-relative path to a `URL`.
 * @param {string} relPath
 * @returns {URL}
 */
function wsUrl(relPath) {
  return new URL(relPath, ROOT_URL);
}

/**
 * Computes lowercase hex SHA-256 digest of a byte buffer.
 * @param {Uint8Array} bytes
 * @returns {Promise<string>}
 */
async function sha256Hex(bytes) {
  const hashBuf = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// --- Pure JS 24-bit RGB Graphics Renderer for CWS Store Assets ---

/**
 * Creates a mutable 24-bit RGB scanline canvas (`stride = 1 + width * 3`).
 * @param {number} width
 * @param {number} height
 */
function createRgbCanvas(width, height) {
  const stride = 1 + width * 3;
  const raw = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // PNG filter byte 0
  }

  /**
   * Fills a rectangle with optional rounded corners and linear vertical gradient.
   * @param {number} rx
   * @param {number} ry
   * @param {number} rw
   * @param {number} rh
   * @param {number} radius
   * @param {[number, number, number]} topRgb
   * @param {[number, number, number]} [botRgb]
   */
  function fillRoundedRect(rx, ry, rw, rh, radius, topRgb, botRgb = topRgb) {
    const x0 = Math.max(0, Math.floor(rx));
    const y0 = Math.max(0, Math.floor(ry));
    const x1 = Math.min(width, Math.ceil(rx + rw));
    const y1 = Math.min(height, Math.ceil(ry + rh));
    const hw = rw * 0.5;
    const hh = rh * 0.5;
    const cx = rx + hw;
    const cy = ry + hh;

    for (let y = y0; y < y1; y++) {
      const t = rh > 1 ? (y - ry) / (rh - 1) : 0;
      const rr = topRgb[0] + (botRgb[0] - topRgb[0]) * t;
      const gg = topRgb[1] + (botRgb[1] - topRgb[1]) * t;
      const bb = topRgb[2] + (botRgb[2] - topRgb[2]) * t;
      const rowBase = y * stride + 1;

      for (let x = x0; x < x1; x++) {
        if (radius > 0) {
          const dx = Math.abs(x + 0.5 - cx) - (hw - radius);
          const dy = Math.abs(y + 0.5 - cy) - (hh - radius);
          if (dx > 0 && dy > 0 && dx * dx + dy * dy > radius * radius) continue;
        }
        const idx = rowBase + x * 3;
        raw[idx] = Math.round(rr);
        raw[idx + 1] = Math.round(gg);
        raw[idx + 2] = Math.round(bb);
      }
    }
  }

  /**
   * Strokes a crisp 1px/2px rounded rectangle border.
   * @param {number} rx
   * @param {number} ry
   * @param {number} rw
   * @param {number} rh
   * @param {number} radius
   * @param {[number, number, number]} rgb
   * @param {number} [thickness=2]
   */
  function strokeRoundedRect(rx, ry, rw, rh, radius, rgb, thickness = 2) {
    const x0 = Math.max(0, Math.floor(rx));
    const y0 = Math.max(0, Math.floor(ry));
    const x1 = Math.min(width, Math.ceil(rx + rw));
    const y1 = Math.min(height, Math.ceil(ry + rh));
    const hw = rw * 0.5;
    const hh = rh * 0.5;
    const cx = rx + hw;
    const cy = ry + hh;

    for (let y = y0; y < y1; y++) {
      const rowBase = y * stride + 1;
      for (let x = x0; x < x1; x++) {
        const dx = Math.abs(x + 0.5 - cx) - (hw - radius);
        const dy = Math.abs(y + 0.5 - cy) - (hh - radius);
        const dist = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) -
          radius;
        if (dist <= 0 && dist >= -thickness) {
          const idx = rowBase + x * 3;
          raw[idx] = rgb[0];
          raw[idx + 1] = rgb[1];
          raw[idx + 2] = rgb[2];
        }
      }
    }
  }

  /**
   * Renders the procedural Voice Orb avatar inside `[cx - rad*2, cx + rad*2]`.
   * @param {number} cx
   * @param {number} cy
   * @param {number} rad
   */
  function drawVoiceOrb(cx, cy, rad) {
    const x0 = Math.max(0, Math.floor(cx - rad * 2.1));
    const y0 = Math.max(0, Math.floor(cy - rad * 2.1));
    const x1 = Math.min(width, Math.ceil(cx + rad * 2.1));
    const y1 = Math.min(height, Math.ceil(cy + rad * 2.1));

    for (let y = y0; y < y1; y++) {
      const ny = (y + 0.5 - cy) / rad;
      const rowBase = y * stride + 1;
      for (let x = x0; x < x1; x++) {
        const nx = (x + 0.5 - cx) / rad;
        const r = Math.hypot(nx, ny);
        if (r > 2.1) continue;

        const idx = rowBase + x * 3;
        let red = raw[idx];
        let green = raw[idx + 1];
        let blue = raw[idx + 2];

        const aura = Math.exp(-1.5 * r * r);
        red += 18 * aura;
        green += 110 * aura;
        blue += 185 * aura;

        // Concentric vocal waveform rings
        const ring1 = Math.exp(-160 * (r - 1.24) ** 2);
        const ring2 = Math.exp(-90 * (r - 1.48) ** 2);
        red += ring1 * 90 + ring2 * 35;
        green += ring1 * 215 + ring2 * 145;
        blue += ring1 * 255 + ring2 * 235;

        if (r < 1.02) {
          const mask = Math.max(0, Math.min(1, (1.02 - r) * 14));
          const z = Math.sqrt(Math.max(0, 1 - Math.min(1, r * r)));
          const wave = 0.5 + 0.5 * Math.sin(nx * 3.8 + ny * 2.7);
          const fresnel = Math.pow(1 - z, 2.6);
          const spec = Math.exp(-16 * ((nx + 0.34) ** 2 + (ny + 0.36) ** 2));

          const orbR = 24 + 45 * wave + 155 * fresnel + 210 * spec;
          const orbG = 125 + 95 * wave + 115 * fresnel + 125 * spec;
          const orbB = 225 + 30 * z + 30 * fresnel;

          red = red * (1 - mask) + orbR * mask;
          green = green * (1 - mask) + orbG * mask;
          blue = blue * (1 - mask) + orbB * mask;
        }

        raw[idx] = Math.max(0, Math.min(255, Math.round(red)));
        raw[idx + 1] = Math.max(0, Math.min(255, Math.round(green)));
        raw[idx + 2] = Math.max(0, Math.min(255, Math.round(blue)));
      }
    }
  }

  /**
   * Renders the procedural Singularity relativistic black hole inside `[cx - rad*2.5, ...]`.
   * @param {number} cx
   * @param {number} cy
   * @param {number} rad
   */
  function drawSingularity(cx, cy, rad) {
    const x0 = Math.max(0, Math.floor(cx - rad * 2.5));
    const y0 = Math.max(0, Math.floor(cy - rad * 2.1));
    const x1 = Math.min(width, Math.ceil(cx + rad * 2.5));
    const y1 = Math.min(height, Math.ceil(cy + rad * 2.1));

    for (let y = y0; y < y1; y++) {
      const ny = (y + 0.5 - cy) / rad;
      const rowBase = y * stride + 1;
      for (let x = x0; x < x1; x++) {
        const nx = (x + 0.5 - cx) / rad;
        const r = Math.hypot(nx, ny);
        if (r > 2.5) continue;

        const idx = rowBase + x * 3;
        let red = raw[idx];
        let green = raw[idx + 1];
        let blue = raw[idx + 2];

        // Elliptical tilted accretion disk + gravitational lensed halo
        const diskR = Math.hypot(nx * 0.55, ny * 2.65);
        const doppler = 0.72 + 0.45 * Math.max(-1, Math.min(1, -nx * 0.65));
        const diskGlow = Math.exp(-3.4 * (diskR - 1.05) ** 2) *
          (0.65 + 0.35 * Math.sin(diskR * 12.0 + Math.atan2(ny, nx) * 2.0));
        const lensedArc = Math.exp(-24 * (r - 0.86) ** 2) + Math.exp(-7 * (r - 0.96) ** 2) * 0.55;
        const intensity = (diskGlow * 1.1 + lensedArc * 0.95) * doppler;

        red += 255 * intensity * 1.15;
        green += 165 * intensity * 0.95;
        blue += 62 * intensity * 0.85;

        // Event horizon shadow core
        if (r < 0.74) {
          const shadow = Math.max(0, Math.min(1, (0.74 - r) * 16));
          red *= 1 - shadow;
          green *= 1 - shadow;
          blue *= 1 - shadow;
        }

        // Photon ring crisp rim
        const photonRing = Math.exp(-180 * (r - 0.75) ** 2);
        red += 255 * photonRing;
        green += 228 * photonRing;
        blue += 185 * photonRing;

        raw[idx] = Math.max(0, Math.min(255, Math.round(red)));
        raw[idx + 1] = Math.max(0, Math.min(255, Math.round(green)));
        raw[idx + 2] = Math.max(0, Math.min(255, Math.round(blue)));
      }
    }
  }

  return {
    raw,
    fillRoundedRect,
    strokeRoundedRect,
    drawVoiceOrb,
    drawSingularity,
  };
}

/**
 * Generates a call-window + extension-popup screenshot mockup (`1280x800` RGB).
 * @param {"voice" | "singularity"} activeShader
 * @returns {Promise<Uint8Array>}
 */
async function generateScreenshotPng(activeShader) {
  const w = 1280;
  const h = 800;
  const c = createRgbCanvas(w, h);

  // Outer studio desktop backdrop
  c.fillRoundedRect(0, 0, w, h, 0, [11, 13, 18], [16, 22, 34]);

  // Browser / Video Call window frame
  c.fillRoundedRect(36, 36, 840, 728, 16, [18, 24, 36], [12, 16, 24]);
  c.strokeRoundedRect(36, 36, 840, 728, 16, [51, 65, 85], 2);

  // Top browser chrome bar + status dot
  c.fillRoundedRect(36, 36, 840, 44, 0, [24, 32, 46]);
  c.fillRoundedRect(60, 52, 12, 12, 6, [248, 113, 113]);
  c.fillRoundedRect(82, 52, 12, 12, 6, [250, 204, 21]);
  c.fillRoundedRect(104, 52, 12, 12, 6, [74, 222, 128]);
  c.fillRoundedRect(260, 46, 380, 24, 6, [15, 20, 30]);

  // Main call video feed area
  c.fillRoundedRect(58, 102, 796, 540, 12, [8, 11, 18], [13, 18, 28]);
  c.strokeRoundedRect(58, 102, 796, 540, 12, [45, 58, 80], 2);

  if (activeShader === "voice") {
    c.drawVoiceOrb(456, 372, 145);
  } else {
    c.drawSingularity(456, 372, 155);
  }

  // Call control dock at bottom of meeting frame
  c.fillRoundedRect(260, 668, 392, 64, 16, [24, 32, 46]);
  c.strokeRoundedRect(260, 668, 392, 64, 16, [56, 72, 96], 1.5);
  c.fillRoundedRect(292, 684, 56, 32, 10, [30, 41, 59]);
  c.fillRoundedRect(364, 684, 56, 32, 10, [14, 58, 82]);
  c.fillRoundedRect(436, 684, 56, 32, 10, [30, 41, 59]);
  c.fillRoundedRect(508, 684, 112, 32, 10, [185, 28, 28]);

  // Right-side Extension Popup card mockup
  c.fillRoundedRect(904, 36, 340, 728, 14, [15, 20, 30], [11, 13, 18]);
  c.strokeRoundedRect(904, 36, 340, 728, 14, [56, 189, 248], 2);

  // Popup live preview canvas
  c.fillRoundedRect(922, 92, 304, 172, 10, [7, 10, 16]);
  c.strokeRoundedRect(922, 92, 304, 172, 10, [51, 65, 85], 1.5);
  if (activeShader === "voice") {
    c.drawVoiceOrb(1074, 178, 48);
  } else {
    c.drawSingularity(1074, 178, 52);
  }

  // Popup shader tabs
  const voiceActive = activeShader === "voice";
  c.fillRoundedRect(922, 284, 148, 34, 8, voiceActive ? [14, 58, 82] : [22, 29, 43]);
  c.strokeRoundedRect(922, 284, 148, 34, 8, voiceActive ? [56, 189, 248] : [51, 65, 85], 1.5);
  c.fillRoundedRect(1078, 284, 148, 34, 8, !voiceActive ? [14, 58, 82] : [22, 29, 43]);
  c.strokeRoundedRect(1078, 284, 148, 34, 8, !voiceActive ? [56, 189, 248] : [51, 65, 85], 1.5);

  // Parameter & audio & camera control cards inside popup
  c.fillRoundedRect(922, 334, 304, 118, 8, [20, 25, 35]);
  c.strokeRoundedRect(922, 334, 304, 118, 8, [51, 65, 85], 1);
  c.fillRoundedRect(1010, 358, 194, 8, 4, [56, 189, 248]);
  c.fillRoundedRect(1010, 392, 140, 8, 4, [56, 189, 248]);
  c.fillRoundedRect(1010, 424, 166, 8, 4, [56, 189, 248]);

  c.fillRoundedRect(922, 468, 304, 134, 8, [20, 25, 35]);
  c.strokeRoundedRect(922, 468, 304, 134, 8, [51, 65, 85], 1);
  c.fillRoundedRect(940, 492, 16, 16, 4, [56, 189, 248]);
  c.fillRoundedRect(1010, 532, 180, 8, 4, [34, 211, 238]);
  c.fillRoundedRect(1010, 566, 150, 8, 4, [34, 211, 238]);

  c.fillRoundedRect(922, 618, 304, 126, 8, [20, 25, 35]);
  c.strokeRoundedRect(922, 618, 304, 126, 8, [51, 65, 85], 1);
  c.fillRoundedRect(1022, 646, 16, 16, 4, [56, 189, 248]);
  c.fillRoundedRect(1010, 694, 190, 8, 4, [56, 189, 248]);

  return await encodePng(w, h, c.raw, 2);
}

/**
 * Generates an opaque 24-bit RGB promo tile showing Voice Orb + Singularity side by side.
 * @param {number} width
 * @param {number} height
 * @returns {Promise<Uint8Array>}
 */
async function generatePromoTilePng(width, height) {
  const c = createRgbCanvas(width, height);
  c.fillRoundedRect(0, 0, width, height, 0, [10, 14, 22], [18, 25, 40]);

  const cardPad = Math.round(height * 0.1);
  const cardW = Math.round((width - cardPad * 3) * 0.5);
  const cardH = height - cardPad * 2;
  const radius = Math.round(Math.min(cardW, cardH) * 0.08);
  const orbRadius = Math.round(Math.min(cardW, cardH) * 0.27);

  // Left card: Voice Orb
  c.fillRoundedRect(cardPad, cardPad, cardW, cardH, radius, [14, 20, 32], [10, 13, 20]);
  c.strokeRoundedRect(cardPad, cardPad, cardW, cardH, radius, [56, 189, 248], 2);
  c.drawVoiceOrb(cardPad + cardW * 0.5, cardPad + cardH * 0.5, orbRadius);

  // Right card: Singularity
  const rightX = cardPad * 2 + cardW;
  c.fillRoundedRect(rightX, cardPad, cardW, cardH, radius, [16, 18, 28], [10, 12, 18]);
  c.strokeRoundedRect(rightX, cardPad, cardW, cardH, radius, [245, 158, 11], 2);
  c.drawSingularity(rightX + cardW * 0.5, cardPad + cardH * 0.5, orbRadius * 0.76);

  return await encodePng(width, height, c.raw, 2);
}

// --- CWS Policy Audit ---

/**
 * Recursively collects production relative file paths under `dirUrl`.
 * @param {URL} dirUrl
 * @param {string} [prefix=""]
 * @returns {Promise<string[]>}
 */
async function collectExtensionFiles(dirUrl, prefix = "") {
  /** @type {string[]} */
  const files = [];
  for await (const entry of Deno.readDir(dirUrl)) {
    if (entry.name.startsWith(".") || entry.name === "Thumbs.db" || entry.name.endsWith(".map")) {
      continue;
    }
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory) {
      if (entry.name === "tests") continue;
      files.push(...(await collectExtensionFiles(new URL(`${entry.name}/`, dirUrl), rel)));
    } else if (entry.isFile) {
      files.push(rel);
    }
  }
  return files.sort();
}

/**
 * Validates `extension/manifest.json` and scans packaged `.js`/`.html` files
 * against Chrome Web Store Manifest V3 rules.
 *
 * @param {string[]} relFiles
 * @returns {Promise<Record<string, any>>}
 */
export async function auditExtensionForCws(relFiles) {
  const fileSet = new Set(relFiles);
  if (!fileSet.has("manifest.json")) {
    throw new Error("CWS Audit: manifest.json missing from extension root.");
  }

  const manifest = JSON.parse(await Deno.readTextFile(wsUrl("extension/manifest.json")));

  if (manifest.manifest_version !== 3) {
    throw new Error("CWS Audit: manifest_version must be 3.");
  }
  if (
    typeof manifest.name !== "string" || manifest.name.length === 0 || manifest.name.length > 75
  ) {
    throw new Error("CWS Audit: manifest.name must be 1..75 characters.");
  }
  if (
    typeof manifest.description !== "string" ||
    manifest.description.length === 0 ||
    manifest.description.length > 132
  ) {
    throw new Error("CWS Audit: manifest.description must be 1..132 characters.");
  }
  if (!manifest.minimum_chrome_version || Number(manifest.minimum_chrome_version) < 111) {
    throw new Error(
      "CWS Audit: minimum_chrome_version >= 111 is required for world: MAIN content scripts.",
    );
  }
  const csp = manifest.content_security_policy?.extension_pages ?? "";
  if (!csp.includes("script-src 'self'")) {
    throw new Error(
      "CWS Audit: content_security_policy.extension_pages must enforce script-src 'self'.",
    );
  }

  // Validate referenced files exist
  const referenced = [];
  if (manifest.icons) referenced.push(...Object.values(manifest.icons));
  if (manifest.action?.default_popup) referenced.push(manifest.action.default_popup);
  if (manifest.action?.default_icon) {
    referenced.push(...Object.values(manifest.action.default_icon));
  }
  if (manifest.options_ui?.page) referenced.push(manifest.options_ui.page);
  if (manifest.background?.service_worker) referenced.push(manifest.background.service_worker);
  if (Array.isArray(manifest.content_scripts)) {
    for (const cs of manifest.content_scripts) {
      if (!Array.isArray(cs.matches) || cs.matches.length === 0) {
        throw new Error("CWS Audit: content_scripts entry is missing matches.");
      }
      for (const pattern of cs.matches) {
        const isAllowedLocalhost = pattern === "http://localhost/*" ||
          pattern === "http://127.0.0.1/*";
        if (!pattern.startsWith("https://") && !isAllowedLocalhost) {
          throw new Error(
            `CWS Audit: insecure content_scripts match pattern "${pattern}" (HTTPS or localhost only).`,
          );
        }
      }
      if (Array.isArray(cs.js)) referenced.push(...cs.js);
    }
  }

  for (const ref of referenced) {
    if (!fileSet.has(String(ref))) {
      throw new Error(`CWS Audit: manifest references missing file "${ref}".`);
    }
  }

  // Static security scan over all packaged JS and HTML files
  const forbiddenJs = [
    { re: /\beval\s*\(/, label: "eval()" },
    { re: /\bnew\s+Function\s*\(/, label: "new Function()" },
    { re: /\bdocument\.write\s*\(/, label: "document.write()" },
  ];
  const forbiddenHtml = [
    { re: /<script(?![^>]*\bsrc=)[^>]*>/i, label: "inline <script> block" },
    {
      re: /<(?:script|link)\b[^>]*\b(?:src|href)\s*=\s*["']https?:\/\//i,
      label: "remote script/stylesheet URL",
    },
  ];

  for (const rel of relFiles) {
    if (rel.endsWith(".js")) {
      const code = await Deno.readTextFile(wsUrl(`extension/${rel}`));
      for (const rule of forbiddenJs) {
        if (rule.re.test(code)) {
          throw new Error(`CWS Audit: ${rel} contains forbidden ${rule.label}.`);
        }
      }
    } else if (rel.endsWith(".html")) {
      const html = await Deno.readTextFile(wsUrl(`extension/${rel}`));
      for (const rule of forbiddenHtml) {
        if (rule.re.test(html)) {
          throw new Error(`CWS Audit: ${rel} contains forbidden ${rule.label}.`);
        }
      }
    }
  }

  return manifest;
}

// --- Zero-Dependency Deterministic ZIP Writer ---

/**
 * Compresses bytes using raw deflate (`CompressionStream("deflate-raw")`).
 * Starts reading before writing/closing to avoid Web Streams backpressure deadlock.
 *
 * @param {Uint8Array} raw
 * @returns {Promise<Uint8Array>}
 */
async function deflateRaw(raw) {
  const cs = new CompressionStream("deflate-raw");
  const writer = cs.writable.getWriter();
  const readPromise = new Response(cs.readable).arrayBuffer();
  await writer.write(new Uint8Array(raw));
  await writer.close();
  return new Uint8Array(await readPromise);
}

/**
 * Builds a deterministic PKZIP archive from sorted `{ name, data }` entries.
 *
 * @param {Array<{ name: string, data: Uint8Array }>} entries
 * @returns {Promise<Uint8Array>}
 */
export async function buildZipArchive(entries) {
  const encoder = new TextEncoder();
  /** @type {Uint8Array[]} */
  const localParts = [];
  /** @type {Uint8Array[]} */
  const centralParts = [];
  let offset = 0;

  // Fixed DOS timestamp (2026-01-01 00:00:00) for reproducible archive checksums
  const dosTime = 0x0000;
  const dosDate = 0x5c21;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const uncompressed = entry.data;
    const compressed = await deflateRaw(uncompressed);
    const crc = crc32(uncompressed);

    // Choose deflate (8) when smaller, otherwise store (0)
    const useDeflate = compressed.length < uncompressed.length;
    const method = useDeflate ? 8 : 0;
    const payload = useDeflate ? compressed : uncompressed;

    // Local file header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed to extract
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, method, true);
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, payload.length, true);
    lv.setUint32(22, uncompressed.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, payload);

    // Central directory header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, method, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, payload.length, true);
    cv.setUint32(24, uncompressed.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + payload.length;
  }

  const centralSize = centralParts.reduce((sum, p) => sum + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalSize = offset + centralSize + eocd.length;
  const zip = new Uint8Array(totalSize);
  let pos = 0;
  for (const part of [...localParts, ...centralParts, eocd]) {
    zip.set(part, pos);
    pos += part.length;
  }
  return zip;
}

/**
 * Runs the full CWS build, store graphic generation, policy audit, and ZIP packaging.
 * @returns {Promise<void>}
 */
export async function packageChromeWebStore() {
  await buildExtension();

  await Deno.mkdir(wsUrl("store/assets"), { recursive: true });
  await Deno.mkdir(wsUrl("dist/cws"), { recursive: true });

  // Generate CWS store assets
  const storeIconBytes = await Deno.readFile(wsUrl("extension/icons/icon-128.png"));
  const assetOutputs = /** @type {Array<[string, Uint8Array]>} */ ([
    ["store/assets/store-icon-128x128.png", storeIconBytes],
    ["store/assets/promo-small-440x280.png", await generatePromoTilePng(440, 280)],
    ["store/assets/promo-marquee-1400x560.png", await generatePromoTilePng(1400, 560)],
    ["store/assets/screenshot-1-voice-orb-1280x800.png", await generateScreenshotPng("voice")],
    [
      "store/assets/screenshot-2-singularity-1280x800.png",
      await generateScreenshotPng("singularity"),
    ],
  ]);

  const storeAssetsMeta = [];
  for (const [relPath, bytes] of assetOutputs) {
    await Deno.writeFile(wsUrl(relPath), bytes);
    storeAssetsMeta.push({
      path: relPath,
      sizeBytes: bytes.length,
      sha256: await sha256Hex(bytes),
    });
  }

  // Collect, audit, and package extension/ files
  const relFiles = await collectExtensionFiles(wsUrl("extension/"));
  const manifest = await auditExtensionForCws(relFiles);
  const version = String(manifest.version);

  const zipEntries = [];
  const entriesMeta = [];
  for (const rel of relFiles) {
    const data = await Deno.readFile(wsUrl(`extension/${rel}`));
    zipEntries.push({ name: rel, data });
    entriesMeta.push({
      path: rel,
      sizeBytes: data.length,
      sha256: await sha256Hex(data),
    });
  }

  const zipBytes = await buildZipArchive(zipEntries);
  const zipRelPath = `dist/cws/shader-avatar-cws-v${version}.zip`;
  await Deno.writeFile(wsUrl(zipRelPath), zipBytes);

  const releaseManifest = {
    version,
    zipFile: zipRelPath,
    zipSizeBytes: zipBytes.length,
    zipSha256: await sha256Hex(zipBytes),
    entryCount: entriesMeta.length,
    entries: entriesMeta,
    storeAssets: storeAssetsMeta,
  };

  await Deno.writeTextFile(
    wsUrl("dist/cws/release-manifest.json"),
    JSON.stringify(releaseManifest, null, 2) + "\n",
  );

  console.log(
    `Packaged ${zipRelPath} (${zipBytes.length} bytes, ${entriesMeta.length} entries) and ${storeAssetsMeta.length} CWS store assets.`,
  );
}

if (import.meta.main) {
  await packageChromeWebStore();
}
