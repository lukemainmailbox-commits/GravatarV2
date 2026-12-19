import assert from "node:assert/strict";
import {
  PWA_ICON_SPECS,
  auditPwa,
  collectHtmlModuleGraph,
  parseSwPrecacheAssets,
  readPngDimensions,
} from "../scripts/build-pwa.js";

const ROOT_URL = new URL("../", import.meta.url);

async function sha256Hex(bytes) {
  const buf = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function createVirtualFs(files) {
  const textDecoder = new TextDecoder();
  return {
    async readTextFile(rel) {
      const val = files[rel];
      if (val === undefined) throw new Error(`Missing virtual file: ${rel}`);
      return typeof val === "string" ? val : textDecoder.decode(val);
    },
    async readFile(rel) {
      const val = files[rel];
      if (val === undefined) throw new Error(`Missing virtual file: ${rel}`);
      return typeof val === "string" ? new TextEncoder().encode(val) : val;
    },
  };
}

Deno.test("auditPwa passes on the workspace and verifies every HTML module import is precached", async () => {
  const result = await auditPwa();
  assert.equal(result.manifest.display, "standalone");
  assert.match(result.cacheVersion, /^[a-f0-9]{12}$/);

  const indexHtml = await Deno.readTextFile(new URL("index.html", ROOT_URL));
  const swSource = await Deno.readTextFile(new URL("sw.js", ROOT_URL));
  const moduleGraph = await collectHtmlModuleGraph(indexHtml, (rel) => Deno.readTextFile(new URL(rel, ROOT_URL)));
  const precached = new Set(parseSwPrecacheAssets(swSource));

  assert.ok(moduleGraph.includes("./src/pwa-register.js"));
  assert.ok(moduleGraph.includes("./src/audio-analysis.js"));
  for (const modPath of moduleGraph) {
    assert.equal(precached.has(modPath), true, `Module ${modPath} must be precached in sw.js`);
  }
});

Deno.test("generated PWA icons exist with valid PNG dimensions and opaque maskable/apple formats", async () => {
  for (const spec of PWA_ICON_SPECS) {
    const bytes = await Deno.readFile(new URL(spec.relPath, ROOT_URL));
    const png = readPngDimensions(bytes);
    assert.equal(png.width, spec.size, `${spec.relPath} width mismatch`);
    assert.equal(png.height, spec.size, `${spec.relPath} height mismatch`);
    if (spec.solid) {
      assert.equal(png.colorType, 2, `${spec.relPath} must be opaque 24-bit RGB PNG`);
    }
  }
});

Deno.test("dist/pwa/release-manifest.json matches SHA-256 checksums of staged files", async () => {
  const manifestUrl = new URL("dist/pwa/release-manifest.json", ROOT_URL);
  const manifest = JSON.parse(await Deno.readTextFile(manifestUrl));

  assert.match(manifest.cacheVersion, /^[a-f0-9]{12}$/);
  assert.equal(manifest.fileCount, manifest.files.length);

  for (const entry of manifest.files) {
    const bytes = await Deno.readFile(new URL(`dist/pwa/${entry.path}`, ROOT_URL));
    assert.equal(bytes.length, entry.size, `Size mismatch for dist/pwa/${entry.path}`);
    assert.equal(await sha256Hex(bytes), entry.sha256, `SHA-256 mismatch for dist/pwa/${entry.path}`);
  }
});

Deno.test("auditPwa rejects missing manifest fields, absolute paths, missing icons, and uncached transitive imports", async () => {
  const baseFiles = {};
  for (const rel of [
    "manifest.webmanifest",
    "index.html",
    "sw.js",
    ...PWA_ICON_SPECS.map((s) => s.relPath),
  ]) {
    baseFiles[rel] = await Deno.readFile(new URL(rel, ROOT_URL));
  }
  const swText = await Deno.readTextFile(new URL("sw.js", ROOT_URL));
  for (const asset of parseSwPrecacheAssets(swText)) {
    const rel = asset === "./" ? "index.html" : asset.replace(/^\.\//, "");
    baseFiles[rel] = await Deno.readFile(new URL(rel, ROOT_URL));
  }

  const goodManifest = JSON.parse(await Deno.readTextFile(new URL("manifest.webmanifest", ROOT_URL)));

  // Missing required field
  const noName = { ...goodManifest };
  delete noName.name;
  await assert.rejects(
    () => auditPwa(createVirtualFs({ ...baseFiles, "manifest.webmanifest": JSON.stringify(noName) })),
    /missing required field "name"/
  );

  // Absolute path breaks subpath hosting
  const absStart = { ...goodManifest, start_url: "/index.html" };
  await assert.rejects(
    () => auditPwa(createVirtualFs({ ...baseFiles, "manifest.webmanifest": JSON.stringify(absStart) })),
    /must start with "\.\/"/
  );

  // Missing icon file
  const missingIconFiles = { ...baseFiles };
  delete missingIconFiles["icons/icon-192.png"];
  await assert.rejects(
    () => auditPwa(createVirtualFs(missingIconFiles)),
    /Missing virtual file: icons\/icon-192\.png/
  );

  // Missing transitive module from PRECACHE_ASSETS
  const badSw = swText.replace(/\s*"\.\/src\/audio-analysis\.js",/, "");
  await assert.rejects(
    () => auditPwa(createVirtualFs({ ...baseFiles, "sw.js": badSw })),
    /audio-analysis\.js.*missing from sw\.js PRECACHE_ASSETS/
  );
});
