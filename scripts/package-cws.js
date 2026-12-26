import { buildExtension, crc32 } from "./build-extension.js";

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
 * @param {URL} [baseDirUrl]
 * @param {(rel: string) => Promise<string>} [readTextFile]
 * @returns {Promise<Record<string, any>>}
 */
export async function auditExtensionForCws(
  relFiles,
  baseDirUrl = wsUrl("extension/"),
  readTextFile = (rel) => Deno.readTextFile(new URL(rel, baseDirUrl)),
) {
  const fileSet = new Set(relFiles);
  if (!fileSet.has("manifest.json")) {
    throw new Error("CWS Audit: manifest.json missing from extension root.");
  }

  const manifest = JSON.parse(await readTextFile("manifest.json"));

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
  const broadWildcardPatterns = new Set(["https://*/*", "http://*/*", "*://*/*", "<all_urls>"]);
  if (Array.isArray(manifest.content_scripts)) {
    for (const cs of manifest.content_scripts) {
      if (!Array.isArray(cs.matches) || cs.matches.length === 0) {
        throw new Error("CWS Audit: content_scripts entry is missing matches.");
      }
      for (const pattern of cs.matches) {
        if (broadWildcardPatterns.has(pattern)) {
          throw new Error(
            `CWS Audit: broad static wildcard match pattern "${pattern}" is not allowed in content_scripts[].matches.`,
          );
        }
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
      const code = await readTextFile(rel);
      for (const rule of forbiddenJs) {
        if (rule.re.test(code)) {
          throw new Error(`CWS Audit: ${rel} contains forbidden ${rule.label}.`);
        }
      }
    } else if (rel.endsWith(".html")) {
      const html = await readTextFile(rel);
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
