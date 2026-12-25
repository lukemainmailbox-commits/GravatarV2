import { encodePng, generateOrbIconPng } from "./build-extension.js";

const ROOT_URL = new URL("../", import.meta.url);
export const PWA_SRC_DIR = "src/pwa/";
const PWA_SRC_URL = new URL(PWA_SRC_DIR, ROOT_URL);
const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

export const PWA_ICON_SPECS = [
  { relPath: "icons/icon-32.png", size: 32, solid: false },
  { relPath: "icons/icon-192.png", size: 192, solid: false },
  { relPath: "icons/icon-512.png", size: 512, solid: false },
  { relPath: "icons/icon-maskable-192.png", size: 192, solid: true, artScale: 0.72 },
  { relPath: "icons/icon-maskable-512.png", size: 512, solid: true, artScale: 0.72 },
  { relPath: "icons/apple-touch-icon-180.png", size: 180, solid: true, artScale: 0.84 },
];

const REQUIRED_MANIFEST_FIELDS = [
  "id",
  "name",
  "short_name",
  "description",
  "start_url",
  "scope",
  "display",
  "background_color",
  "theme_color",
];

function wsUrl(relPath) {
  return new URL(relPath, ROOT_URL);
}

export function resolvePwaSourceUrl(relPath) {
  if (typeof relPath !== "string" || relPath.trim() === "") {
    throw new Error(`Invalid PWA source path: expected a non-empty string.`);
  }
  if (relPath.startsWith("/") || relPath.includes("\\")) {
    throw new Error(`Invalid PWA source path "${relPath}".`);
  }
  if (relPath.split("/").includes("..")) {
    throw new Error(`Invalid PWA source path "${relPath}": parent traversal is not allowed.`);
  }
  if (relPath === "src/pwa" || relPath.startsWith(PWA_SRC_DIR)) {
    throw new Error(`Invalid PWA source path "${relPath}": omit the "${PWA_SRC_DIR}" prefix.`);
  }
  return relPath.startsWith("src/") ? new URL(relPath, ROOT_URL) : new URL(relPath, PWA_SRC_URL);
}

async function sha256Hex(bytes) {
  const hashBuf = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function normalizeRelPath(fromRelPath, specifier) {
  const fromDirParts = fromRelPath.split("/").slice(0, -1).filter((part) =>
    part !== "." && part !== ""
  );
  const specParts = specifier.split("/");
  const stack = [...fromDirParts];
  for (const part of specParts) {
    if (part === "." || part === "") continue;
    if (part === "..") {
      if (stack.length === 0) {
        throw new Error(
          `PWA Audit: import "${specifier}" from "${fromRelPath}" escapes the PWA root.`,
        );
      }
      stack.pop();
    } else {
      stack.push(part);
    }
  }
  return "./" + stack.join("/");
}

function toPlainRelPath(dotRelPath) {
  return dotRelPath === "./" ? "index.html" : dotRelPath.replace(/^\.\//, "");
}

function isRelativeSubpathSafe(value) {
  return typeof value === "string" && value.startsWith("./");
}

export async function generateSolidOrbIconPng(size, options = {}) {
  const artScale = options.artScale ?? 0.72;
  const stride = size * 3 + 1;
  const raw = new Uint8Array(stride * size);
  const center = size * 0.5;
  const artHalf = size * 0.5 * artScale;

  for (let y = 0; y < size; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const nx = (x + 0.5 - center) / artHalf;
      const ny = (y + 0.5 - center) / artHalf;
      const r = Math.hypot(nx, ny);

      let red = 11;
      let green = 13;
      let blue = 18;

      const aura = Math.exp(-3.4 * r * r);
      red += 36 * aura;
      green += 140 * aura;
      blue += 220 * aura;

      const orbMask = Math.max(0, Math.min(1, (0.56 - r) * 6.0));
      const ring = Math.exp(-38.0 * (r - 0.62) * (r - 0.62));
      const rim = Math.max(0, 1 - r / 0.56);
      const spec = Math.exp(-18.0 * ((nx + 0.18) ** 2 + (ny + 0.20) ** 2));

      red += orbMask * (30 + 95 * (1 - rim) + 180 * spec) + ring * 145;
      green += orbMask * (155 + 80 * rim + 120 * spec) + ring * 215;
      blue += orbMask * (245 + 10 * rim) + ring * 255;

      const idx = rowStart + 1 + x * 3;
      raw[idx] = Math.max(0, Math.min(255, Math.round(red)));
      raw[idx + 1] = Math.max(0, Math.min(255, Math.round(green)));
      raw[idx + 2] = Math.max(0, Math.min(255, Math.round(blue)));
    }
  }

  return await encodePng(size, size, raw, 2);
}

export function readPngDimensions(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 26) {
    throw new Error("Invalid PNG: buffer too short.");
  }
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) {
      throw new Error("Invalid PNG: bad signature.");
    }
  }
  const type = new TextDecoder().decode(bytes.subarray(12, 16));
  if (type !== "IHDR") {
    throw new Error(`Invalid PNG: expected IHDR chunk, got "${type}".`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    width: view.getUint32(16, false),
    height: view.getUint32(20, false),
    colorType: bytes[25],
  };
}

function extractModuleImports(source) {
  const imports = [];
  const re = /(?:^|\n)\s*import\s+(?:[^;"']*?\s+from\s+)?["'](\.{1,2}\/[^"']+)["']/g;
  let match;
  while ((match = re.exec(source)) !== null) {
    imports.push(match[1]);
  }
  return imports;
}

function assertNoRootRelativePaths(label, htmlText, moduleScriptBody, moduleSources) {
  if (htmlText) {
    const htmlWithoutBlocks = htmlText
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/(<script\b[^>]*>)[\s\S]*?(<\/script>)/gi, "$1$2")
      .replace(/<style\b[\s\S]*?<\/style>/gi, "");

    const attrRe = /\b(?:href|src)\s*=\s*["'](\/(?!\/)[^"']*)["']/i;
    const attrMatch = htmlWithoutBlocks.match(attrRe);
    if (attrMatch) {
      throw new Error(
        `PWA Audit: ${label} root-relative path "${
          attrMatch[1]
        }" breaks GitHub Pages subpath hosting.`,
      );
    }
  }

  const staticImportRe = /(?:^|\n)\s*import\s+(?:[^;"']*?\s+from\s+)?["'](\/(?!\/)[^"']+)["']/;
  const dynamicImportRe = /\bimport\s*\(\s*["'](\/(?!\/)[^"']+)["']\s*\)/;
  const targets = moduleScriptBody ? [[label, moduleScriptBody], ...moduleSources] : moduleSources;
  for (const [targetLabel, source] of targets) {
    const match = source.match(staticImportRe) || source.match(dynamicImportRe);
    if (match) {
      throw new Error(
        `PWA Audit: ${targetLabel} root-relative path "${
          match[1]
        }" breaks GitHub Pages subpath hosting.`,
      );
    }
  }
}

function extractStylesheetLinks(htmlText) {
  const hrefs = [];
  const re = /<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi;
  let tagMatch;
  while ((tagMatch = re.exec(htmlText)) !== null) {
    const hrefMatch = tagMatch[0].match(/\bhref=["']([^"']+)["']/i);
    if (hrefMatch) hrefs.push(hrefMatch[1]);
  }
  return hrefs;
}

async function listFilesRecursive(dirUrl, prefix = "") {
  const files = [];
  for await (const entry of Deno.readDir(dirUrl)) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory) {
      files.push(...(await listFilesRecursive(new URL(`${entry.name}/`, dirUrl), rel)));
    } else if (entry.isFile) {
      files.push(rel);
    }
  }
  return files.sort();
}

export async function collectHtmlModuleGraph(indexHtml, readTextFile) {
  const scriptMatch = indexHtml.match(/<script\s+type="module">([\s\S]*?)<\/script>/);
  if (!scriptMatch) {
    throw new Error('PWA Audit: index.html must contain a <script type="module"> block.');
  }

  const visited = new Set();
  const queue = [];

  for (const spec of extractModuleImports(scriptMatch[1])) {
    queue.push(normalizeRelPath("index.html", spec));
  }

  while (queue.length > 0) {
    const modPath = queue.shift();
    if (visited.has(modPath)) continue;
    visited.add(modPath);

    const src = await readTextFile(toPlainRelPath(modPath));
    for (const spec of extractModuleImports(src)) {
      const next = normalizeRelPath(modPath, spec);
      if (!visited.has(next)) {
        queue.push(next);
      }
    }
  }

  return Array.from(visited).sort();
}

export function parseSwPrecacheAssets(swSource) {
  const blockMatch = swSource.match(/const\s+PRECACHE_ASSETS\s*=\s*\[([\s\S]*?)\]\s*;/);
  if (!blockMatch) {
    throw new Error("PWA Audit: sw.js is missing PRECACHE_ASSETS array.");
  }
  const assets = [];
  const strRe = /["']([^"']+)["']/g;
  let match;
  while ((match = strRe.exec(blockMatch[1])) !== null) {
    assets.push(match[1]);
  }
  return assets;
}

export async function computePwaContentHash(entries) {
  const sorted = [...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const encoder = new TextEncoder();
  const chunks = [];
  let total = 0;

  for (const [relPath, bytes] of sorted) {
    const header = encoder.encode(`${relPath}\0${bytes.length}\0`);
    chunks.push(header, bytes);
    total += header.length + bytes.length;
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.length;
  }

  const fullHex = await sha256Hex(combined);
  return fullHex.slice(0, 12);
}

export function stampSwCacheVersion(swSource, version) {
  if (!/^[a-f0-9]{12,}$/i.test(version)) {
    throw new Error(`Invalid PWA cache version "${version}".`);
  }
  const re = /const\s+CACHE_VERSION\s*=\s*["'][^"']*["']\s*;/;
  if (!re.test(swSource)) {
    throw new Error("sw.js is missing const CACHE_VERSION declaration.");
  }
  return swSource.replace(re, `const CACHE_VERSION = "${version}";`);
}

export async function auditPwa(options = {}) {
  const resolveUrl = options.baseDirUrl
    ? (rel) => new URL(rel, options.baseDirUrl)
    : resolvePwaSourceUrl;
  const readTextFile = options.readTextFile ?? ((rel) => Deno.readTextFile(resolveUrl(rel)));
  const readFile = options.readFile ?? ((rel) => Deno.readFile(resolveUrl(rel)));

  const manifestRaw = await readTextFile("manifest.webmanifest");
  const manifest = JSON.parse(manifestRaw);

  for (const field of REQUIRED_MANIFEST_FIELDS) {
    if (typeof manifest[field] !== "string" || manifest[field].trim() === "") {
      throw new Error(`PWA Audit: manifest.webmanifest missing required field "${field}".`);
    }
  }
  if (manifest.display !== "standalone") {
    throw new Error(
      `PWA Audit: manifest display must be "standalone" (got "${manifest.display}").`,
    );
  }

  for (const field of ["id", "start_url", "scope"]) {
    if (!isRelativeSubpathSafe(manifest[field])) {
      throw new Error(
        `PWA Audit: manifest "${field}" must start with "./" (got "${manifest[field]}").`,
      );
    }
  }

  if (!Array.isArray(manifest.icons) || manifest.icons.length === 0) {
    throw new Error("PWA Audit: manifest.webmanifest must declare icons.");
  }

  let hasAny192 = false;
  let hasAny512 = false;
  let hasMaskable = false;

  for (const icon of manifest.icons) {
    if (!isRelativeSubpathSafe(icon.src)) {
      throw new Error(`PWA Audit: manifest icon src must start with "./" (got "${icon.src}").`);
    }
    if (icon.type !== "image/png") {
      throw new Error(`PWA Audit: manifest icon "${icon.src}" must have type "image/png".`);
    }
    const sizeMatch = typeof icon.sizes === "string" ? icon.sizes.match(/^(\d+)x(\d+)$/) : null;
    if (!sizeMatch) {
      throw new Error(`PWA Audit: manifest icon "${icon.src}" has invalid sizes "${icon.sizes}".`);
    }
    const declaredW = Number(sizeMatch[1]);
    const declaredH = Number(sizeMatch[2]);
    const bytes = await readFile(toPlainRelPath(icon.src));
    const png = readPngDimensions(bytes);
    if (png.width !== declaredW || png.height !== declaredH) {
      throw new Error(
        `PWA Audit: icon "${icon.src}" dimensions ${png.width}x${png.height} do not match declared ${declaredW}x${declaredH}.`,
      );
    }
    const purposes = String(icon.purpose || "any").split(/\s+/);
    if (purposes.includes("maskable")) {
      if (png.colorType !== 2) {
        throw new Error(`PWA Audit: maskable icon "${icon.src}" must be opaque 24-bit RGB PNG.`);
      }
      if (png.width >= 192 && png.height >= 192) {
        hasMaskable = true;
      }
    }
    if (purposes.includes("any")) {
      if (png.width === 192 && png.height === 192) hasAny192 = true;
      if (png.width === 512 && png.height === 512) hasAny512 = true;
    }
  }

  if (!hasAny192 || !hasAny512 || !hasMaskable) {
    throw new Error(
      "PWA Audit: manifest must include 192x192 and 512x512 'any' PNG icons plus a >=192x192 'maskable' PNG icon.",
    );
  }

  if (!Array.isArray(manifest.shortcuts)) {
    throw new Error("PWA Audit: manifest.webmanifest must declare shader shortcuts.");
  }
  const requiredHashes = new Set(["#horizon", "#singularity", "#voice", "#custom"]);
  let hasDocsShortcut = false;
  for (const shortcut of manifest.shortcuts) {
    if (!isRelativeSubpathSafe(shortcut.url)) {
      throw new Error(`PWA Audit: shortcut url must start with "./" (got "${shortcut.url}").`);
    }
    if (shortcut.url === "./docs.html") {
      hasDocsShortcut = true;
    }
    for (const hash of requiredHashes) {
      if (shortcut.url.endsWith(hash)) requiredHashes.delete(hash);
    }
    if (Array.isArray(shortcut.icons)) {
      for (const sIcon of shortcut.icons) {
        if (!isRelativeSubpathSafe(sIcon.src)) {
          throw new Error(
            `PWA Audit: shortcut icon src must start with "./" (got "${sIcon.src}").`,
          );
        }
        await readFile(toPlainRelPath(sIcon.src));
      }
    }
  }
  if (requiredHashes.size > 0) {
    throw new Error(
      `PWA Audit: manifest shortcuts missing ${Array.from(requiredHashes).join(", ")}.`,
    );
  }
  if (!hasDocsShortcut) {
    throw new Error('PWA Audit: manifest shortcuts missing "./docs.html".');
  }

  for (
    const spec of [
      { relPath: "icons/icon-32.png", size: 32, opaque: false },
      { relPath: "icons/apple-touch-icon-180.png", size: 180, opaque: true },
    ]
  ) {
    const png = readPngDimensions(await readFile(spec.relPath));
    if (png.width !== spec.size || png.height !== spec.size) {
      throw new Error(
        `PWA Audit: "${spec.relPath}" expected ${spec.size}x${spec.size}, got ${png.width}x${png.height}.`,
      );
    }
    if (spec.opaque && png.colorType !== 2) {
      throw new Error(`PWA Audit: "${spec.relPath}" must be opaque 24-bit RGB PNG.`);
    }
  }

  const swSource = await readTextFile("sw.js");
  new Function(swSource);

  const versionMatch = swSource.match(/const\s+CACHE_VERSION\s*=\s*["']([^"']+)["']\s*;/);
  if (!versionMatch || !/^[a-f0-9]{12,}$/i.test(versionMatch[1])) {
    throw new Error("PWA Audit: sw.js must define a valid hex CACHE_VERSION.");
  }

  const precacheAssets = parseSwPrecacheAssets(swSource);
  if (precacheAssets.length === 0) {
    throw new Error("PWA Audit: sw.js PRECACHE_ASSETS must not be empty.");
  }

  const precacheSet = new Set(precacheAssets);
  for (
    const requiredAsset of ["./index.html", "./docs.html", "./privacy.html", "./styles/site.css"]
  ) {
    if (!precacheSet.has(requiredAsset)) {
      throw new Error(
        `PWA Audit: required asset "${requiredAsset}" is missing from sw.js PRECACHE_ASSETS.`,
      );
    }
  }

  for (const asset of precacheAssets) {
    if (!isRelativeSubpathSafe(asset)) {
      throw new Error(`PWA Audit: sw.js precache asset must start with "./" (got "${asset}").`);
    }
    await readFile(toPlainRelPath(asset));
  }

  const htmlPages = Array.from(
    new Set(precacheAssets.filter((asset) => asset.endsWith(".html"))),
  ).sort();
  const requiredHtmlPatterns = [
    [/<link\s+rel="manifest"\s+href="\.\/manifest\.webmanifest"/, "manifest link"],
    [/<meta\s+name="theme-color"\s+content="#0b0d12"/, "theme-color meta"],
    [
      /<link\s+rel="apple-touch-icon"[^>]*href="\.\/icons\/apple-touch-icon-180\.png"/,
      "apple-touch-icon link",
    ],
    [/<link\s+rel="icon"[^>]*href="\.\/icons\/icon-32\.png"/, "favicon link"],
    [/viewport-fit=cover/, "viewport-fit=cover"],
  ];

  const allModules = new Set();
  const stylesheets = new Set();
  for (const pageAsset of htmlPages) {
    const pageRel = toPlainRelPath(pageAsset);
    const pageHtml = await readTextFile(pageRel);
    const moduleScriptMatches = pageHtml.match(/<script\s+type="module">/g) || [];
    if (moduleScriptMatches.length !== 1) {
      throw new Error(
        `PWA Audit: ${pageRel} must contain exactly one <script type="module"> block (found ${moduleScriptMatches.length}).`,
      );
    }
    const moduleScriptBodyMatch = pageHtml.match(/<script\s+type="module">([\s\S]*?)<\/script>/);
    assertNoRootRelativePaths(
      pageRel,
      pageHtml,
      moduleScriptBodyMatch ? moduleScriptBodyMatch[1] : "",
      [],
    );

    for (const [pattern, label] of requiredHtmlPatterns) {
      if (!pattern.test(pageHtml)) {
        throw new Error(`PWA Audit: ${pageRel} missing ${label}.`);
      }
    }

    for (const href of extractStylesheetLinks(pageHtml)) {
      if (!isRelativeSubpathSafe(href)) {
        throw new Error(`PWA Audit: ${pageRel} stylesheet "${href}" must start with "./".`);
      }
      if (!precacheSet.has(href)) {
        throw new Error(
          `PWA Audit: stylesheet "${href}" linked by ${pageRel} is missing from sw.js PRECACHE_ASSETS.`,
        );
      }
      const cssText = await readTextFile(toPlainRelPath(href));
      if (/url\(\s*["']?\/(?!\/)/i.test(cssText)) {
        throw new Error(`PWA Audit: ${toPlainRelPath(href)} contains a root-relative url() path.`);
      }
      stylesheets.add(href);
    }

    const pageModules = await collectHtmlModuleGraph(pageHtml, readTextFile);
    if (!pageModules.includes("./pwa-register.js")) {
      throw new Error(`PWA Audit: ${pageRel} must transitively import ./pwa-register.js.`);
    }
    for (const modPath of pageModules) {
      allModules.add(modPath);
    }
  }

  const moduleGraph = Array.from(allModules).sort();
  const moduleSources = [];
  for (const modPath of moduleGraph) {
    if (!precacheSet.has(modPath)) {
      throw new Error(
        `PWA Audit: imported module "${modPath}" is missing from sw.js PRECACHE_ASSETS.`,
      );
    }
    moduleSources.push([modPath, await readTextFile(toPlainRelPath(modPath))]);
  }
  assertNoRootRelativePaths("modules", "", "", moduleSources);

  return {
    manifest,
    cacheVersion: versionMatch[1],
    precacheAssets,
    moduleGraph,
    htmlPages,
    stylesheets: Array.from(stylesheets).sort(),
  };
}

export async function auditPagesBundle(options = {}) {
  const baseDirUrl = options.baseDirUrl ?? wsUrl("dist/pwa/");
  const readTextFile = options.readTextFile ??
    ((rel) => Deno.readTextFile(new URL(rel, baseDirUrl)));
  const readFile = options.readFile ?? ((rel) => Deno.readFile(new URL(rel, baseDirUrl)));
  const listFiles = options.listFiles ?? (() => listFilesRecursive(baseDirUrl));

  const audit = await auditPwa({ baseDirUrl, readTextFile, readFile });

  let noJekyllBytes;
  try {
    noJekyllBytes = await readFile(".nojekyll");
  } catch (err) {
    throw new Error(
      `Pages Bundle Audit: missing .nojekyll marker (${
        err instanceof Error ? err.message : String(err)
      }).`,
    );
  }
  if (noJekyllBytes.length !== 0) {
    throw new Error(
      `Pages Bundle Audit: .nojekyll must be empty (got ${noJekyllBytes.length} bytes).`,
    );
  }

  let releaseManifestRaw;
  try {
    releaseManifestRaw = await readTextFile("release-manifest.json");
  } catch (err) {
    throw new Error(
      `Pages Bundle Audit: missing release-manifest.json (${
        err instanceof Error ? err.message : String(err)
      }).`,
    );
  }
  const releaseManifest = JSON.parse(releaseManifestRaw);
  if (releaseManifest.cacheVersion !== audit.cacheVersion) {
    throw new Error(
      `Pages Bundle Audit: release-manifest cacheVersion "${releaseManifest.cacheVersion}" does not match sw.js "${audit.cacheVersion}".`,
    );
  }
  if (
    !Array.isArray(releaseManifest.files) ||
    releaseManifest.fileCount !== releaseManifest.files.length
  ) {
    throw new Error(
      "Pages Bundle Audit: release-manifest.json fileCount does not match files length.",
    );
  }

  const expectedPaths = new Set(["release-manifest.json"]);
  let hasNoJekyllEntry = false;
  for (const entry of releaseManifest.files) {
    if (entry.path === ".nojekyll") hasNoJekyllEntry = true;
    expectedPaths.add(entry.path);
    const bytes = await readFile(entry.path);
    if (bytes.length !== entry.size) {
      throw new Error(
        `Pages Bundle Audit: size mismatch for "${entry.path}" (expected ${entry.size}, got ${bytes.length}).`,
      );
    }
    const digest = await sha256Hex(bytes);
    if (digest !== entry.sha256) {
      throw new Error(
        `Pages Bundle Audit: SHA-256 mismatch for "${entry.path}" (expected ${entry.sha256}, got ${digest}).`,
      );
    }
  }
  if (!hasNoJekyllEntry) {
    throw new Error("Pages Bundle Audit: release-manifest.json must list .nojekyll.");
  }

  const actualFiles = await listFiles();
  for (const rel of actualFiles) {
    if (!expectedPaths.has(rel)) {
      throw new Error(`Pages Bundle Audit: stray unmanifested file "${rel}" in Pages bundle.`);
    }
  }
  const actualSet = new Set(actualFiles);
  for (const rel of expectedPaths) {
    if (!actualSet.has(rel)) {
      throw new Error(`Pages Bundle Audit: expected file "${rel}" is missing from Pages bundle.`);
    }
  }

  return { ...audit, releaseManifest };
}

export async function buildPwa() {
  await Deno.mkdir(resolvePwaSourceUrl("icons/"), { recursive: true });

  for (const spec of PWA_ICON_SPECS) {
    const png = spec.solid
      ? await generateSolidOrbIconPng(spec.size, { artScale: spec.artScale })
      : await generateOrbIconPng(spec.size);
    await Deno.writeFile(resolvePwaSourceUrl(spec.relPath), png);
  }

  const swTemplate = await Deno.readTextFile(resolvePwaSourceUrl("sw.js"));
  const precacheAssets = parseSwPrecacheAssets(swTemplate);
  const hashFiles = Array.from(
    new Set(precacheAssets.map(toPlainRelPath)),
  ).sort();

  const entries = [];
  for (const relPath of hashFiles) {
    entries.push([relPath, await Deno.readFile(resolvePwaSourceUrl(relPath))]);
  }
  const cacheVersion = await computePwaContentHash(entries);
  const stampedSw = stampSwCacheVersion(swTemplate, cacheVersion);

  const audit = await auditPwa();

  const outDirUrl = wsUrl("dist/pwa/");
  try {
    await Deno.remove(outDirUrl, { recursive: true });
  } catch (err) {
    if (!(err instanceof Deno.errors.NotFound)) throw err;
  }
  await Deno.mkdir(outDirUrl, { recursive: true });

  const stageFiles = Array.from(new Set([...hashFiles, "sw.js"])).sort();
  const manifestEntries = [];

  for (const relPath of stageFiles) {
    const bytes = relPath === "sw.js"
      ? new TextEncoder().encode(stampedSw)
      : await Deno.readFile(resolvePwaSourceUrl(relPath));
    const dstUrl = new URL(relPath, outDirUrl);
    const parentPath = relPath.split("/").slice(0, -1).join("/");
    if (parentPath) {
      await Deno.mkdir(new URL(`${parentPath}/`, outDirUrl), { recursive: true });
    }
    await Deno.writeFile(dstUrl, bytes);
    manifestEntries.push({
      path: relPath,
      size: bytes.length,
      sha256: await sha256Hex(bytes),
    });
  }

  const emptyBytes = new Uint8Array(0);
  await Deno.writeFile(new URL(".nojekyll", outDirUrl), emptyBytes);
  manifestEntries.push({
    path: ".nojekyll",
    size: 0,
    sha256: await sha256Hex(emptyBytes),
  });
  manifestEntries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  const releaseManifest = {
    cacheVersion,
    fileCount: manifestEntries.length,
    files: manifestEntries,
  };
  await Deno.writeTextFile(
    new URL("release-manifest.json", outDirUrl),
    JSON.stringify(releaseManifest, null, 2) + "\n",
  );

  await auditPagesBundle({ baseDirUrl: outDirUrl });

  console.log(
    `Built offline PWA (${PWA_ICON_SPECS.length} icons, cacheVersion=${cacheVersion}, ${manifestEntries.length} staged files in dist/pwa/).`,
  );
  return { ...audit, releaseManifest };
}

if (import.meta.main) {
  await buildPwa();
}
