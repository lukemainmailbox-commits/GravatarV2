import { fileURLToPath } from "node:url";
import { buildExtension, generateOrbIconPng } from "./build-extension.js";

const ROOT_URL = new URL("../", import.meta.url);

export const SAFARI_EXTENSION_VERSION = "1.0.0";

const VERSION_RE = /^\d+(?:\.\d+)*$/;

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
 * @param {{ version?: string }} [options={}]
 * @returns {Record<string, any>}
 */
export function createSafariManifest(chromeManifest, options = {}) {
  const safariManifest = structuredClone(chromeManifest);
  delete safariManifest.minimum_chrome_version;
  delete safariManifest.version_name;

  const version = options.version ?? SAFARI_EXTENSION_VERSION;
  if (typeof version !== "string" || !VERSION_RE.test(version)) {
    throw new Error(`Invalid Safari extension version "${version}".`);
  }
  safariManifest.version = version;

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
 * @param {{ version?: string }} [options={}]
 * @returns {Promise<{ version: string, fileCount: number }>}
 */
export async function buildSafariWebExtension(options = {}) {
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
  const safariManifest = createSafariManifest(chromeManifest, options);
  await Deno.writeTextFile(
    new URL("manifest.json", outDirUrl),
    JSON.stringify(safariManifest, null, 2) + "\n",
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
    JSON.stringify(releaseManifest, null, 2) + "\n",
  );

  console.log(
    `Built dist/safari/web-extension/ (${entries.length} files, min Safari ${releaseManifest.minSafariVersion}).`,
  );
  return { version, fileCount: entries.length };
}

/**
 * Generates the Swift macOS + iOS Safari Web Extension Xcode project in
 * `safari/Shader Avatar/` using `xcrun safari-web-extension-converter`.
 *
 * @param {{
 *   rootUrl?: URL,
 *   webExtDir?: string,
 *   projectLocation?: string,
 *   appName?: string,
 *   bundleIdentifier?: string,
 *   mkdir?: (path: string) => Promise<void>,
 *   runCommand?: (command: string, args: string[]) => Promise<{ success: boolean, code: number, stdout: string, stderr: string }>,
 * }} [options={}]
 * @returns {Promise<void>}
 */
export async function convertSafariXcodeProject(options = {}) {
  const rootUrl = options.rootUrl ?? ROOT_URL;
  const webExtPath = options.webExtDir ??
    fileURLToPath(new URL("dist/safari/web-extension", rootUrl));
  const projectLocation = options.projectLocation ?? fileURLToPath(new URL("safari", rootUrl));
  const appName = options.appName ?? "Shader Avatar";
  const bundleIdentifier = options.bundleIdentifier ?? "com.shaderavatar.extension";
  const mkdir = options.mkdir ?? ((path) => Deno.mkdir(path, { recursive: true }));
  const runCommand = options.runCommand ?? (async (command, args) => {
    const out = await new Deno.Command(command, {
      args,
      stdout: "piped",
      stderr: "piped",
    }).output();
    return {
      success: out.success,
      code: out.code,
      stdout: new TextDecoder().decode(out.stdout),
      stderr: new TextDecoder().decode(out.stderr),
    };
  });

  await mkdir(projectLocation);

  const out = await runCommand("xcrun", [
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
  ]);
  if (!out.success) {
    throw new Error(
      `safari-web-extension-converter failed (exit ${out.code}):\n${out.stdout}\n${out.stderr}`,
    );
  }
  console.log(`Generated Safari Xcode project at ${projectLocation}/${appName}/`);
}

if (import.meta.main) {
  await buildSafariWebExtension();
  if (!Deno.args.includes("--no-xcode")) {
    let bundleIdentifier;
    for (let i = 0; i < Deno.args.length; i++) {
      const arg = Deno.args[i];
      if (arg === "--bundle-id" && Deno.args[i + 1]) {
        bundleIdentifier = Deno.args[i + 1];
        i++;
      } else if (arg.startsWith("--bundle-id=")) {
        bundleIdentifier = arg.slice("--bundle-id=".length);
      }
    }
    await convertSafariXcodeProject(bundleIdentifier ? { bundleIdentifier } : {});
  }
}
