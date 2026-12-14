/**
 * @fileoverview Zero-dependency Deno packager for the Safari Web Extension and
 * macOS/iOS Xcode container app (`safari/Shader Avatar/`).
 *
 * 1. Rebuilds `extension/` via `buildExtension()`.
 * 2. Populates `dist/safari/web-extension/` with Safari-tailored `manifest.json`
 *    and 256px / 512px Retina PNG icons, plus `dist/safari/release-manifest.json`.
 * 3. Runs `xcrun safari-web-extension-converter` to generate the Swift Xcode
 *    project in `safari/Shader Avatar/` (pass `--no-xcode` to skip step 3).
 *
 * Usage:
 *   deno run --allow-read --allow-write --allow-run scripts/build-safari.js
 */

import { buildExtension, generateOrbIconPng } from "./build-extension.js";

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

/**
 * Transforms the Chrome Web Store `manifest.json` into a Safari Web Extension
 * manifest (stripping Chrome-only keys, adding 256/512 Retina icons,
 * `web_accessible_resources` for Safari 16.4–17.x fallback injection, and
 * `browser_specific_settings.safari`).
 *
 * @param {Record<string, any>} chromeManifest
 * @returns {Record<string, any>}
 */
export function createSafariManifest(chromeManifest) {
  const safariManifest = structuredClone(chromeManifest);
  delete safariManifest.minimum_chrome_version;
  delete safariManifest.version_name;

  safariManifest.icons = {
    ...(safariManifest.icons ?? {}),
    "256": "icons/icon-256.png",
    "512": "icons/icon-512.png",
  };

  safariManifest.web_accessible_resources = [
    {
      resources: ["page-bridge.js"],
      matches: ["https://*/*", "http://localhost/*", "http://127.0.0.1/*"],
    },
  ];

  safariManifest.browser_specific_settings = {
    ...(safariManifest.browser_specific_settings ?? {}),
    safari: {
      strict_min_version: "16.4",
    },
  };

  return safariManifest;
}

/**
 * Recursively collects production relative file paths under `dirUrl`.
 * @param {URL} dirUrl
 * @param {string} [prefix=""]
 * @returns {Promise<string[]>}
 */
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
 * Builds `dist/safari/web-extension/` and `dist/safari/release-manifest.json`.
 * @returns {Promise<{ version: string, fileCount: number }>}
 */
export async function buildSafariWebExtension() {
  await buildExtension();

  const outDirUrl = wsUrl("dist/safari/web-extension/");
  try {
    await Deno.remove(outDirUrl, { recursive: true });
  } catch (err) {
    if (!(err instanceof Deno.errors.NotFound)) throw err;
  }
  await Deno.mkdir(outDirUrl, { recursive: true });

  const relFiles = await collectFiles(wsUrl("extension/"));
  for (const rel of relFiles) {
    const destUrl = new URL(rel, outDirUrl);
    const parentUrl = new URL("./", destUrl);
    await Deno.mkdir(parentUrl, { recursive: true });
    const bytes = await Deno.readFile(wsUrl(`extension/${rel}`));
    await Deno.writeFile(destUrl, bytes);
  }

  // Write Safari-tailored manifest.json
  const chromeManifest = JSON.parse(await Deno.readTextFile(wsUrl("extension/manifest.json")));
  const safariManifest = createSafariManifest(chromeManifest);
  await Deno.writeTextFile(
    new URL("manifest.json", outDirUrl),
    JSON.stringify(safariManifest, null, 2) + "\n"
  );

  // Generate 256px and 512px Retina PNG icons for Safari & macOS/iOS app container
  for (const size of [256, 512]) {
    const png = await generateOrbIconPng(size);
    await Deno.writeFile(new URL(`icons/icon-${size}.png`, outDirUrl), png);
  }

  // Record SHA-256 checksums for all files in dist/safari/web-extension/
  const safariFiles = await collectFiles(outDirUrl);
  const entries = [];
  for (const rel of safariFiles) {
    const data = await Deno.readFile(new URL(rel, outDirUrl));
    entries.push({
      path: rel,
      sizeBytes: data.length,
      sha256: await sha256Hex(data),
    });
  }

  const version = String(safariManifest.version);
  const releaseManifest = {
    target: "safari-web-extension",
    version,
    minSafariVersion: safariManifest.browser_specific_settings.safari.strict_min_version,
    entryCount: entries.length,
    entries,
  };

  await Deno.writeTextFile(
    wsUrl("dist/safari/release-manifest.json"),
    JSON.stringify(releaseManifest, null, 2) + "\n"
  );

  console.log(
    `Built dist/safari/web-extension/ (${entries.length} files, min Safari ${releaseManifest.minSafariVersion}).`
  );
  return { version, fileCount: entries.length };
}

/**
 * Generates the Swift macOS + iOS Safari Web Extension Xcode project in
 * `safari/Shader Avatar/` using `xcrun safari-web-extension-converter`.
 *
 * @param {{ webExtDir?: string, projectLocation?: string, appName?: string, bundleIdentifier?: string }} [options={}]
 * @returns {Promise<void>}
 */
export async function convertSafariXcodeProject(options = {}) {
  const webExtPath = options.webExtDir ?? wsUrl("dist/safari/web-extension").pathname;
  const projectLocation = options.projectLocation ?? wsUrl("safari").pathname;
  const appName = options.appName ?? "Shader Avatar";
  const bundleIdentifier = options.bundleIdentifier ?? "com.shaderavatar.extension";

  await Deno.mkdir(wsUrl("safari/"), { recursive: true });

  const cmd = new Deno.Command("xcrun", {
    args: [
      "safari-web-extension-converter",
      webExtPath,
      "--project-location",
      projectLocation,
      "--app-name",
      appName,
      "--bundle-identifier",
      bundleIdentifier,
      "--swift",
      "--copy-resources",
      "--no-open",
      "--no-prompt",
      "--force",
    ],
    stdout: "piped",
    stderr: "piped",
  });

  const out = await cmd.output();
  const stdoutText = new TextDecoder().decode(out.stdout);
  const stderrText = new TextDecoder().decode(out.stderr);
  if (!out.success) {
    throw new Error(
      `safari-web-extension-converter failed (exit ${out.code}):\n${stdoutText}\n${stderrText}`
    );
  }
  console.log(`Generated Safari Xcode project at ${projectLocation}/${appName}/`);
}

if (import.meta.main) {
  await buildSafariWebExtension();
  if (!Deno.args.includes("--no-xcode")) {
    await convertSafariXcodeProject();
  }
}
