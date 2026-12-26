import { buildExtension } from "./build-extension.js";
import { buildZipArchive } from "./package-cws.js";

const ROOT_URL = new URL("../", import.meta.url);

export const DEFAULT_GECKO_ID = "shader-avatar@luke-morgan.com";
export const MIN_FIREFOX_VERSION = "140.0";
export const FIREFOX_EXTENSION_VERSION = "1.0.0";
export const FIREFOX_MAX_NAME_LENGTH = 45;

const GECKO_EMAIL_ID_RE = /^[a-zA-Z0-9\-._]+@[a-zA-Z0-9\-._]+\.[a-zA-Z0-9\-._]+$/;
const GECKO_UUID_ID_RE =
  /^\{[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\}$/;
const VERSION_RE = /^\d+(?:\.\d+)*$/;

function wsUrl(relPath) {
  return new URL(relPath, ROOT_URL);
}

async function sha256Hex(bytes) {
  const hashBuf = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Transforms a Chrome Web Store MV3 manifest into a Firefox 140+ MV3 manifest
 * using a non-persistent event page (`background.scripts`) and Gecko metadata.
 *
 * @param {Record<string, any>} chromeManifest
 * @param {{ geckoId?: string, minVersion?: string, version?: string, name?: string }} [options={}]
 * @returns {Record<string, any>}
 */
export function createFirefoxManifest(chromeManifest, options = {}) {
  const firefoxManifest = structuredClone(chromeManifest);
  delete firefoxManifest.minimum_chrome_version;
  delete firefoxManifest.version_name;
  delete firefoxManifest.web_accessible_resources;

  const version = options.version ?? FIREFOX_EXTENSION_VERSION;
  if (typeof version !== "string" || !VERSION_RE.test(version)) {
    throw new Error(`Invalid Firefox extension version "${version}".`);
  }
  firefoxManifest.version = version;

  const name = options.name ?? firefoxManifest.name;
  if (
    typeof name !== "string" || name.trim().length === 0 || name.length > FIREFOX_MAX_NAME_LENGTH
  ) {
    throw new Error(
      `Invalid Firefox extension name "${name}" (must be 1..${FIREFOX_MAX_NAME_LENGTH} characters).`,
    );
  }
  firefoxManifest.name = name;

  const bg = firefoxManifest.background ?? {};
  const bgEntry = typeof bg.service_worker === "string" && bg.service_worker
    ? bg.service_worker
    : (Array.isArray(bg.scripts) && bg.scripts.length > 0 ? bg.scripts[0] : "background.js");

  firefoxManifest.background = {
    scripts: [bgEntry],
    type: bg.type || "module",
  };

  firefoxManifest.browser_specific_settings = {
    ...(firefoxManifest.browser_specific_settings ?? {}),
    gecko: {
      id: options.geckoId ?? DEFAULT_GECKO_ID,
      strict_min_version: options.minVersion ?? MIN_FIREFOX_VERSION,
      data_collection_permissions: {
        required: ["none"],
      },
    },
  };

  return firefoxManifest;
}

async function collectFiles(dirUrl, prefix = "") {
  /** @type {string[]} */
  const files = [];
  for await (const entry of Deno.readDir(dirUrl)) {
    if (entry.name.startsWith(".") || entry.name === "Thumbs.db" || entry.name.endsWith(".map")) {
      continue;
    }
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory) {
      if (entry.name === "tests") continue;
      files.push(...(await collectFiles(new URL(`${entry.name}/`, dirUrl), rel)));
    } else if (entry.isFile) {
      files.push(rel);
    }
  }
  return files.sort();
}

/**
 * Audits a built Firefox MV3 extension directory (or in-memory file map) against
 * Gecko and addons.mozilla.org (AMO) submission requirements.
 *
 * @param {string[]} relFiles
 * @param {URL} [baseDirUrl]
 * @param {(rel: string) => Promise<string>} [readTextFile]
 * @returns {Promise<Record<string, any>>}
 */
export async function auditExtensionForFirefox(
  relFiles,
  baseDirUrl = wsUrl("dist/firefox/web-extension/"),
  readTextFile = (rel) => Deno.readTextFile(new URL(rel, baseDirUrl)),
) {
  const fileSet = new Set(relFiles);
  if (!fileSet.has("manifest.json")) {
    throw new Error("Firefox Audit: manifest.json missing from extension root.");
  }

  const manifest = JSON.parse(await readTextFile("manifest.json"));

  if (manifest.manifest_version !== 3) {
    throw new Error("Firefox Audit: manifest_version must be 3.");
  }
  if (
    typeof manifest.name !== "string" ||
    manifest.name.trim().length === 0 ||
    manifest.name.length > FIREFOX_MAX_NAME_LENGTH
  ) {
    throw new Error(
      `Firefox Audit: manifest.name must be 1..${FIREFOX_MAX_NAME_LENGTH} characters.`,
    );
  }
  if (
    typeof manifest.description !== "string" ||
    manifest.description.length === 0 ||
    manifest.description.length > 132
  ) {
    throw new Error("Firefox Audit: manifest.description must be 1..132 characters.");
  }
  const csp = manifest.content_security_policy?.extension_pages ?? "";
  if (!csp.includes("script-src 'self'")) {
    throw new Error(
      "Firefox Audit: content_security_policy.extension_pages must enforce script-src 'self'.",
    );
  }

  if (manifest.background?.service_worker !== undefined) {
    throw new Error(
      "Firefox Audit: background.service_worker must not be present; use background.scripts.",
    );
  }
  if (
    !Array.isArray(manifest.background?.scripts) ||
    manifest.background.scripts.length === 0 ||
    !manifest.background.scripts.every((s) => typeof s === "string" && s.length > 0)
  ) {
    throw new Error("Firefox Audit: background.scripts must be a non-empty array of script paths.");
  }

  const gecko = manifest.browser_specific_settings?.gecko;
  if (
    typeof gecko?.id !== "string" ||
    (!GECKO_EMAIL_ID_RE.test(gecko.id) && !GECKO_UUID_ID_RE.test(gecko.id))
  ) {
    throw new Error("Firefox Audit: browser_specific_settings.gecko.id is missing or invalid.");
  }
  if (typeof gecko.strict_min_version !== "string" || !VERSION_RE.test(gecko.strict_min_version)) {
    throw new Error(
      "Firefox Audit: browser_specific_settings.gecko.strict_min_version is missing or invalid.",
    );
  }
  const minMajor = Number(gecko.strict_min_version.split(".")[0]);
  if (!Number.isFinite(minMajor) || minMajor < 140) {
    throw new Error(
      "Firefox Audit: browser_specific_settings.gecko.strict_min_version must be >= 140.0.",
    );
  }
  const requiredData = gecko.data_collection_permissions?.required;
  if (
    !Array.isArray(requiredData) ||
    requiredData.length === 0 ||
    !requiredData.every((item) => typeof item === "string" && item.length > 0)
  ) {
    throw new Error(
      "Firefox Audit: browser_specific_settings.gecko.data_collection_permissions.required is missing or empty.",
    );
  }

  const referenced = [];
  if (manifest.icons) referenced.push(...Object.values(manifest.icons));
  if (manifest.action?.default_popup) referenced.push(manifest.action.default_popup);
  if (manifest.action?.default_icon) {
    referenced.push(...Object.values(manifest.action.default_icon));
  }
  if (manifest.options_ui?.page) referenced.push(manifest.options_ui.page);
  referenced.push(...manifest.background.scripts);

  if (Array.isArray(manifest.content_scripts)) {
    for (const cs of manifest.content_scripts) {
      if (!Array.isArray(cs.matches) || cs.matches.length === 0) {
        throw new Error("Firefox Audit: content_scripts entry is missing matches.");
      }
      for (const pattern of cs.matches) {
        const isAllowedLocalhost = pattern === "http://localhost/*" ||
          pattern === "http://127.0.0.1/*";
        if (!pattern.startsWith("https://") && !isAllowedLocalhost) {
          throw new Error(
            `Firefox Audit: insecure content_scripts match pattern "${pattern}" (HTTPS or localhost only).`,
          );
        }
      }
      if (Array.isArray(cs.js)) referenced.push(...cs.js);
    }
  }

  for (const ref of referenced) {
    if (!fileSet.has(String(ref))) {
      throw new Error(`Firefox Audit: manifest references missing file "${ref}".`);
    }
  }

  const forbiddenJs = [
    { re: /\beval\s*\(/, label: "eval()" },
    { re: /\bnew\s+Function\s*\(/, label: "new Function()" },
    { re: /\bdocument\.write\s*\(/, label: "document.write()" },
    { re: /\.innerHTML\s*=/, label: "innerHTML assignment" },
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
          throw new Error(`Firefox Audit: ${rel} contains forbidden ${rule.label}.`);
        }
      }
    } else if (rel.endsWith(".html")) {
      const html = await readTextFile(rel);
      for (const rule of forbiddenHtml) {
        if (rule.re.test(html)) {
          throw new Error(`Firefox Audit: ${rel} contains forbidden ${rule.label}.`);
        }
      }
    }
  }

  return manifest;
}

/**
 * Builds `dist/firefox/web-extension/`, audits it for Firefox/AMO compliance,
 * packages a deterministic `.xpi` archive, and writes SHA-256 metadata.
 *
 * @param {{ geckoId?: string, minVersion?: string, version?: string, name?: string }} [options={}]
 * @returns {Promise<{ version: string, xpiFile: string, entryCount: number }>}
 */
export async function buildFirefoxExtension(options = {}) {
  await buildExtension();

  const outDirUrl = wsUrl("dist/firefox/web-extension/");
  try {
    await Deno.remove(outDirUrl, { recursive: true });
  } catch (err) {
    if (!(err instanceof Deno.errors.NotFound)) throw err;
  }
  await Deno.mkdir(outDirUrl, { recursive: true });

  const relFiles = await collectFiles(wsUrl("extension/"));
  for (const rel of relFiles) {
    const destUrl = new URL(rel, outDirUrl);
    await Deno.mkdir(new URL("./", destUrl), { recursive: true });
    const bytes = await Deno.readFile(wsUrl(`extension/${rel}`));
    await Deno.writeFile(destUrl, bytes);
  }

  const chromeManifest = JSON.parse(await Deno.readTextFile(wsUrl("extension/manifest.json")));
  const firefoxManifest = createFirefoxManifest(chromeManifest, options);
  await Deno.writeTextFile(
    new URL("manifest.json", outDirUrl),
    JSON.stringify(firefoxManifest, null, 2) + "\n",
  );

  const firefoxFiles = await collectFiles(outDirUrl);
  const auditedManifest = await auditExtensionForFirefox(firefoxFiles, outDirUrl);
  const version = String(auditedManifest.version);

  const zipEntries = [];
  const entriesMeta = [];
  for (const rel of firefoxFiles) {
    const data = await Deno.readFile(new URL(rel, outDirUrl));
    zipEntries.push({ name: rel, data });
    entriesMeta.push({
      path: rel,
      sizeBytes: data.length,
      sha256: await sha256Hex(data),
    });
  }

  const xpiBytes = await buildZipArchive(zipEntries);
  const xpiRelPath = `dist/firefox/shader-avatar-firefox-v${version}.xpi`;
  await Deno.writeFile(wsUrl(xpiRelPath), xpiBytes);

  const releaseManifest = {
    target: "firefox-web-extension",
    version,
    geckoId: auditedManifest.browser_specific_settings.gecko.id,
    minFirefoxVersion: auditedManifest.browser_specific_settings.gecko.strict_min_version,
    xpiFile: xpiRelPath,
    xpiSizeBytes: xpiBytes.length,
    xpiSha256: await sha256Hex(xpiBytes),
    entryCount: entriesMeta.length,
    entries: entriesMeta,
  };

  await Deno.writeTextFile(
    wsUrl("dist/firefox/release-manifest.json"),
    JSON.stringify(releaseManifest, null, 2) + "\n",
  );

  console.log(
    `Built ${xpiRelPath} (${xpiBytes.length} bytes, ${entriesMeta.length} entries, min Firefox ${releaseManifest.minFirefoxVersion}).`,
  );
  return { version, xpiFile: xpiRelPath, entryCount: entriesMeta.length };
}

if (import.meta.main) {
  await buildFirefoxExtension();
}
