import assert from "node:assert/strict";
import {
  auditPagesBundle,
  auditPwa,
  collectHtmlModuleGraph,
  parseSwPrecacheAssets,
  PWA_ICON_SPECS,
  PWA_SRC_DIR,
  readPngDimensions,
  resolvePwaSourceUrl,
  stampSwCacheVersion,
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
    async listFiles() {
      return Object.keys(files).sort();
    },
  };
}

Deno.test("auditPwa passes on the workspace and verifies multi-page HTML, CSS, and module imports are precached", async () => {
  const result = await auditPwa();
  assert.equal(result.manifest.display, "standalone");
  assert.equal(result.manifest.name, "Shader Avatar — Extension & Docs");
  assert.equal(result.manifest.short_name, "Shader Avatar");
  assert.match(result.cacheVersion, /^[a-f0-9]{12}$/);

  const shortcutUrls = result.manifest.shortcuts.map((s) => s.url);
  assert.ok(shortcutUrls.some((u) => u.endsWith("#horizon")));
  assert.ok(shortcutUrls.some((u) => u.endsWith("#singularity")));
  assert.ok(shortcutUrls.some((u) => u.endsWith("#voice")));
  assert.ok(shortcutUrls.some((u) => u.endsWith("#custom")));
  assert.ok(shortcutUrls.includes("./docs.html"));

  const swSource = await Deno.readTextFile(resolvePwaSourceUrl("sw.js"));
  const precached = new Set(parseSwPrecacheAssets(swSource));
  for (const page of ["./index.html", "./docs.html", "./privacy.html", "./styles/site.css"]) {
    assert.equal(precached.has(page), true, `${page} must be precached in sw.js`);
  }

  for (const htmlFile of ["index.html", "docs.html", "privacy.html"]) {
    const html = await Deno.readTextFile(resolvePwaSourceUrl(htmlFile));
    const moduleGraph = await collectHtmlModuleGraph(
      html,
      (rel) => Deno.readTextFile(resolvePwaSourceUrl(rel)),
    );
    assert.ok(
      moduleGraph.includes("./pwa-register.js"),
      `${htmlFile} must transitively import ./pwa-register.js`,
    );
    for (const modPath of moduleGraph) {
      assert.equal(precached.has(modPath), true, `Module ${modPath} must be precached in sw.js`);
    }
  }
  assert.ok(result.moduleGraph.includes("./site-config.js"));
  assert.ok(result.moduleGraph.includes("./site-ui.js"));
  assert.ok(result.moduleGraph.includes("./docs-search.js"));
  assert.ok(result.moduleGraph.includes("./src/avatar-engine.js"));
  assert.ok(result.moduleGraph.includes("./src/avatar-settings.js"));
  assert.ok(result.moduleGraph.includes("./src/custom-shader-panel.js"));
  assert.ok(result.moduleGraph.includes("./src/shaders/custom-shader-validator.js"));
  assert.ok(result.moduleGraph.includes("./src/llm/shader-prompt.js"));
  assert.ok(result.moduleGraph.includes("./src/llm/shader-llm-client.js"));
});

Deno.test("generated PWA icons exist with valid PNG dimensions and opaque maskable/apple formats", async () => {
  for (const spec of PWA_ICON_SPECS) {
    const bytes = await Deno.readFile(resolvePwaSourceUrl(spec.relPath));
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
    assert.equal(
      await sha256Hex(bytes),
      entry.sha256,
      `SHA-256 mismatch for dist/pwa/${entry.path}`,
    );
  }
});

Deno.test("auditPwa rejects missing manifest fields, absolute paths, missing icons, and uncached transitive imports", async () => {
  const baseFiles = {};
  for (
    const rel of [
      "manifest.webmanifest",
      "index.html",
      "sw.js",
      ...PWA_ICON_SPECS.map((s) => s.relPath),
    ]
  ) {
    baseFiles[rel] = await Deno.readFile(resolvePwaSourceUrl(rel));
  }
  const swText = await Deno.readTextFile(resolvePwaSourceUrl("sw.js"));
  for (const asset of parseSwPrecacheAssets(swText)) {
    const rel = asset === "./" ? "index.html" : asset.replace(/^\.\//, "");
    baseFiles[rel] = await Deno.readFile(resolvePwaSourceUrl(rel));
  }

  const goodManifest = JSON.parse(
    await Deno.readTextFile(resolvePwaSourceUrl("manifest.webmanifest")),
  );

  // Missing required field
  const noName = { ...goodManifest };
  delete noName.name;
  await assert.rejects(
    () =>
      auditPwa(createVirtualFs({ ...baseFiles, "manifest.webmanifest": JSON.stringify(noName) })),
    /missing required field "name"/,
  );

  // Absolute path breaks subpath hosting
  const absStart = { ...goodManifest, start_url: "/index.html" };
  await assert.rejects(
    () =>
      auditPwa(createVirtualFs({ ...baseFiles, "manifest.webmanifest": JSON.stringify(absStart) })),
    /must start with "\.\/"/,
  );

  // Missing icon file
  const missingIconFiles = { ...baseFiles };
  delete missingIconFiles["icons/icon-192.png"];
  await assert.rejects(
    () => auditPwa(createVirtualFs(missingIconFiles)),
    /Missing virtual file: icons\/icon-192\.png/,
  );

  // Missing transitive module from PRECACHE_ASSETS
  const badSw = swText.replace(/\s*"\.\/src\/audio-analysis\.js",/, "");
  await assert.rejects(
    () => auditPwa(createVirtualFs({ ...baseFiles, "sw.js": badSw })),
    /audio-analysis\.js.*missing from sw\.js PRECACHE_ASSETS/,
  );
});

Deno.test("auditPwa rejects root-relative URLs and imports while allowing relative, anchor, and https links", async () => {
  const baseFiles = {};
  const swText = await Deno.readTextFile(resolvePwaSourceUrl("sw.js"));
  for (
    const rel of [
      "manifest.webmanifest",
      "index.html",
      "sw.js",
      ...PWA_ICON_SPECS.map((s) => s.relPath),
    ]
  ) {
    baseFiles[rel] = await Deno.readFile(resolvePwaSourceUrl(rel));
  }
  for (const asset of parseSwPrecacheAssets(swText)) {
    const rel = asset === "./" ? "index.html" : asset.replace(/^\.\//, "");
    baseFiles[rel] = await Deno.readFile(resolvePwaSourceUrl(rel));
  }

  const indexText = new TextDecoder().decode(baseFiles["index.html"]);
  const docsText = new TextDecoder().decode(baseFiles["docs.html"]);
  const privacyText = new TextDecoder().decode(baseFiles["privacy.html"]);
  const allowedHtml = indexText.replace(
    "</body>",
    '  <a href="https://example.com/docs">Docs</a>\n</body>',
  );
  await auditPwa(createVirtualFs({ ...baseFiles, "index.html": allowedHtml }));

  await assert.rejects(
    () =>
      auditPwa(
        createVirtualFs({
          ...baseFiles,
          "index.html": indexText.replace("./icons/icon-32.png", "/icons/icon-32.png"),
        }),
      ),
    /root-relative path "\/icons\/icon-32\.png"/,
  );

  await assert.rejects(
    () =>
      auditPwa(
        createVirtualFs({
          ...baseFiles,
          "index.html": indexText.replace(
            "</body>",
            '  <script src="/src/pwa-register.js"></script>\n</body>',
          ),
        }),
      ),
    /root-relative path "\/src\/pwa-register\.js"/,
  );

  const mutatedIndexImport = indexText.replace(
    'from "./src/audio-analysis.js"',
    'from "/src/audio-analysis.js"',
  );
  assert.notEqual(mutatedIndexImport, indexText);
  await assert.rejects(
    () => auditPwa(createVirtualFs({ ...baseFiles, "index.html": mutatedIndexImport })),
    /root-relative path "\/src\/audio-analysis\.js"/,
  );

  const mutatedDocsCss = docsText.replace("./styles/site.css", "/styles/site.css");
  assert.notEqual(mutatedDocsCss, docsText);
  await assert.rejects(
    () => auditPwa(createVirtualFs({ ...baseFiles, "docs.html": mutatedDocsCss })),
    /root-relative path "\/styles\/site\.css"|must start with "\.\/"/,
  );

  const mutatedPrivacyLink = privacyText.replace('href="./docs.html"', 'href="/docs.html"');
  assert.notEqual(mutatedPrivacyLink, privacyText);
  await assert.rejects(
    () => auditPwa(createVirtualFs({ ...baseFiles, "privacy.html": mutatedPrivacyLink })),
    /root-relative path "\/docs\.html"/,
  );

  const mutatedDocsImport = docsText.replace(
    'from "./docs-search.js"',
    'from "/docs-search.js"',
  );
  assert.notEqual(mutatedDocsImport, docsText);
  await assert.rejects(
    () => auditPwa(createVirtualFs({ ...baseFiles, "docs.html": mutatedDocsImport })),
    /root-relative path "\/docs-search\.js"/,
  );

  const pwaRegText = new TextDecoder().decode(baseFiles["pwa-register.js"]);
  await assert.rejects(
    () =>
      auditPwa(
        createVirtualFs({
          ...baseFiles,
          "pwa-register.js": `import "/src/audio-analysis.js";\n${pwaRegText}`,
        }),
      ),
    /root-relative path "\/src\/audio-analysis\.js"/,
  );
});

Deno.test("auditPwa rejects missing docs shortcut, missing secondary metadata, and uncached docs-only assets", async () => {
  const baseFiles = {};
  const swText = await Deno.readTextFile(resolvePwaSourceUrl("sw.js"));
  for (
    const rel of [
      "manifest.webmanifest",
      "index.html",
      "docs.html",
      "privacy.html",
      "styles/site.css",
      "sw.js",
      ...PWA_ICON_SPECS.map((s) => s.relPath),
    ]
  ) {
    baseFiles[rel] = await Deno.readFile(resolvePwaSourceUrl(rel));
  }
  for (const asset of parseSwPrecacheAssets(swText)) {
    const rel = asset === "./" ? "index.html" : asset.replace(/^\.\//, "");
    baseFiles[rel] = await Deno.readFile(resolvePwaSourceUrl(rel));
  }

  const goodManifest = JSON.parse(
    await Deno.readTextFile(resolvePwaSourceUrl("manifest.webmanifest")),
  );
  const noDocsShortcut = {
    ...goodManifest,
    shortcuts: goodManifest.shortcuts.filter((s) => s.url !== "./docs.html"),
  };
  await assert.rejects(
    () =>
      auditPwa(
        createVirtualFs({ ...baseFiles, "manifest.webmanifest": JSON.stringify(noDocsShortcut) }),
      ),
    /\.\/docs\.html/,
  );

  const noCustomShortcut = {
    ...goodManifest,
    shortcuts: goodManifest.shortcuts.filter((s) => !s.url.endsWith("#custom")),
  };
  await assert.rejects(
    () =>
      auditPwa(
        createVirtualFs({ ...baseFiles, "manifest.webmanifest": JSON.stringify(noCustomShortcut) }),
      ),
    /#custom/,
  );

  const swNoPanel = swText.replace(/\s*"\.\/src\/custom-shader-panel\.js",/, "");
  await assert.rejects(
    () => auditPwa(createVirtualFs({ ...baseFiles, "sw.js": swNoPanel })),
    /custom-shader-panel\.js.*missing from sw\.js PRECACHE_ASSETS/,
  );

  const swNoEngine = swText.replace(/\s*"\.\/src\/avatar-engine\.js",/, "");
  await assert.rejects(
    () => auditPwa(createVirtualFs({ ...baseFiles, "sw.js": swNoEngine })),
    /avatar-engine\.js.*missing from sw\.js PRECACHE_ASSETS/,
  );

  const swNoDocsSearch = swText.replace(/\s*"\.\/docs-search\.js",/, "");
  await assert.rejects(
    () => auditPwa(createVirtualFs({ ...baseFiles, "sw.js": swNoDocsSearch })),
    /docs-search\.js.*missing from sw\.js PRECACHE_ASSETS/,
  );

  const swNoCss = swText.replace(/\s*"\.\/styles\/site\.css",/, "");
  await assert.rejects(
    () => auditPwa(createVirtualFs({ ...baseFiles, "sw.js": swNoCss })),
    /styles\/site\.css.*missing from sw\.js PRECACHE_ASSETS/,
  );

  const docsText = new TextDecoder().decode(baseFiles["docs.html"]);
  await assert.rejects(
    () =>
      auditPwa(
        createVirtualFs({
          ...baseFiles,
          "docs.html": docsText.replace(/<link\s+rel="manifest"[^>]*>/, ""),
        }),
      ),
    /docs\.html missing manifest link/,
  );

  const privacyText = new TextDecoder().decode(baseFiles["privacy.html"]);
  await assert.rejects(
    () =>
      auditPwa(
        createVirtualFs({
          ...baseFiles,
          "privacy.html": privacyText.replace(/<meta\s+name="theme-color"[^>]*>/, ""),
        }),
      ),
    /privacy\.html missing theme-color meta/,
  );
});

Deno.test("auditPagesBundle passes on dist/pwa/ and verifies multi-page files, .nojekyll, and manifest integrity", async () => {
  const result = await auditPagesBundle({ baseDirUrl: new URL("dist/pwa/", ROOT_URL) });
  assert.match(result.cacheVersion, /^[a-f0-9]{12}$/);

  const stagedPaths = new Set(result.releaseManifest.files.map((f) => f.path));
  for (const rel of ["index.html", "docs.html", "privacy.html", "styles/site.css", ".nojekyll"]) {
    assert.equal(stagedPaths.has(rel), true, `Expected ${rel} in dist/pwa/release-manifest.json`);
  }

  const noJekyll = await Deno.readFile(new URL("dist/pwa/.nojekyll", ROOT_URL));
  assert.equal(noJekyll.length, 0);

  const noJekyllEntry = result.releaseManifest.files.find((f) => f.path === ".nojekyll");
  assert.ok(noJekyllEntry, ".nojekyll must be listed in dist/pwa/release-manifest.json");
  assert.equal(noJekyllEntry.size, 0);
  assert.equal(noJekyllEntry.sha256, await sha256Hex(noJekyll));
});

Deno.test("auditPagesBundle rejects missing .nojekyll, missing manifest, stray files, and checksum drift", async () => {
  const distUrl = new URL("dist/pwa/", ROOT_URL);
  const manifestText = await Deno.readTextFile(new URL("release-manifest.json", distUrl));
  const manifest = JSON.parse(manifestText);
  const baseFiles = {
    "release-manifest.json": new TextEncoder().encode(manifestText),
  };
  for (const entry of manifest.files) {
    baseFiles[entry.path] = await Deno.readFile(new URL(entry.path, distUrl));
  }

  // Happy baseline using virtual FS
  await auditPagesBundle(createVirtualFs(baseFiles));

  // Missing .nojekyll
  const noNoJekyll = { ...baseFiles };
  delete noNoJekyll[".nojekyll"];
  await assert.rejects(
    () => auditPagesBundle(createVirtualFs(noNoJekyll)),
    /\.nojekyll/,
  );

  // Missing release-manifest.json
  const noManifest = { ...baseFiles };
  delete noManifest["release-manifest.json"];
  await assert.rejects(
    () => auditPagesBundle(createVirtualFs(noManifest)),
    /release-manifest\.json/,
  );

  // Stray unmanifested files
  for (const stray of ["README.md", ".DS_Store", "extension/manifest.json"]) {
    await assert.rejects(
      () =>
        auditPagesBundle(
          createVirtualFs({
            ...baseFiles,
            [stray]: "unexpected",
          }),
        ),
      /stray|unmanifested/i,
    );
  }

  // Corrupted file bytes (checksum mismatch)
  await assert.rejects(
    () =>
      auditPagesBundle(
        createVirtualFs({
          ...baseFiles,
          "manifest.webmanifest": new TextEncoder().encode(
            new TextDecoder().decode(baseFiles["manifest.webmanifest"]) + " ",
          ),
        }),
      ),
    /size|sha-256|checksum/i,
  );
});

Deno.test("stampSwCacheVersion replaces only the CACHE_VERSION value", () => {
  const source = 'const CACHE_VERSION = "000000000000";\nconst OTHER = "keep";\n';
  assert.equal(
    stampSwCacheVersion(source, "abcdef123456"),
    'const CACHE_VERSION = "abcdef123456";\nconst OTHER = "keep";\n',
  );
});

Deno.test("stampSwCacheVersion rejects non-hex versions and sources without CACHE_VERSION", () => {
  assert.throws(
    () => stampSwCacheVersion('const CACHE_VERSION = "000000000000";', "not-hex!"),
    /Invalid PWA cache version/,
  );
  assert.throws(() => stampSwCacheVersion("const OTHER = 1;", "abcdef123456"), /CACHE_VERSION/);
});

Deno.test("buildPwa stamps the staged dist/pwa/sw.js and never rewrites the tracked src/pwa/sw.js", async () => {
  const script = await Deno.readTextFile(new URL("scripts/build-pwa.js", ROOT_URL));
  assert.equal(
    /write(?:Text)?File\(\s*(?:wsUrl\("(?:src\/pwa\/)?sw\.js"\)|resolvePwaSourceUrl\("sw\.js"\))/
      .test(
        script,
      ),
    false,
    "build-pwa.js must not write the workspace sw.js template",
  );
  assert.match(script, /stampedSw/, "build-pwa.js must stage the stamped service worker");

  const swTemplate = await Deno.readTextFile(resolvePwaSourceUrl("sw.js"));
  assert.match(
    swTemplate,
    /const\s+CACHE_VERSION\s*=\s*"000000000000"\s*;/,
    "tracked src/pwa/sw.js must keep placeholder CACHE_VERSION",
  );
});

Deno.test("PWA_SRC_DIR and resolvePwaSourceUrl route PWA assets to src/pwa/ and shared core modules to src/", () => {
  assert.equal(PWA_SRC_DIR, "src/pwa/");
  assert.equal(
    resolvePwaSourceUrl("index.html").href,
    new URL("src/pwa/index.html", ROOT_URL).href,
  );
  assert.equal(
    resolvePwaSourceUrl("site-ui.js").href,
    new URL("src/pwa/site-ui.js", ROOT_URL).href,
  );
  assert.equal(
    resolvePwaSourceUrl("styles/site.css").href,
    new URL("src/pwa/styles/site.css", ROOT_URL).href,
  );
  assert.equal(
    resolvePwaSourceUrl("icons/icon-192.png").href,
    new URL("src/pwa/icons/icon-192.png", ROOT_URL).href,
  );
  assert.equal(
    resolvePwaSourceUrl("src/audio-analysis.js").href,
    new URL("src/audio-analysis.js", ROOT_URL).href,
  );
});

Deno.test("resolvePwaSourceUrl rejects invalid, escaping, and double-prefixed paths", () => {
  for (
    const badPath of [
      null,
      123,
      "",
      "   ",
      "/index.html",
      "icons\\icon-32.png",
      "../extension/manifest.json",
      "src/../index.html",
      "src/pwa",
      "src/pwa/index.html",
    ]
  ) {
    assert.throws(
      () => resolvePwaSourceUrl(badPath),
      /Invalid PWA source path/,
      `Expected resolvePwaSourceUrl(${JSON.stringify(badPath)}) to throw`,
    );
  }
});

Deno.test("auditPwa rejects parent-directory import escapes from PWA pages", async () => {
  const baseFiles = {};
  const swText = await Deno.readTextFile(resolvePwaSourceUrl("sw.js"));
  for (
    const rel of [
      "manifest.webmanifest",
      "index.html",
      "sw.js",
      ...PWA_ICON_SPECS.map((s) => s.relPath),
    ]
  ) {
    baseFiles[rel] = await Deno.readFile(resolvePwaSourceUrl(rel));
  }
  for (const asset of parseSwPrecacheAssets(swText)) {
    const rel = asset === "./" ? "index.html" : asset.replace(/^\.\//, "");
    baseFiles[rel] = await Deno.readFile(resolvePwaSourceUrl(rel));
  }

  const indexText = new TextDecoder().decode(baseFiles["index.html"]);
  const escapedSideEffectIndex = indexText.replace(
    '<script type="module">',
    '<script type="module">\n    import "../audio-analysis.js";',
  );
  await assert.rejects(
    () => auditPwa(createVirtualFs({ ...baseFiles, "index.html": escapedSideEffectIndex })),
    /PWA Audit.*escapes the PWA root/,
  );

  const escapedFromIndex = indexText.replace(
    'from "./src/audio-analysis.js"',
    'from "../audio-analysis.js"',
  );
  assert.notEqual(escapedFromIndex, indexText);
  await assert.rejects(
    () => auditPwa(createVirtualFs({ ...baseFiles, "index.html": escapedFromIndex })),
    /PWA Audit.*escapes the PWA root/,
  );
});

Deno.test("no stale PWA source files or directories remain at repo root or old src/ paths", async () => {
  for (
    const stale of [
      "index.html",
      "docs.html",
      "privacy.html",
      "manifest.webmanifest",
      "sw.js",
      "styles",
      "icons",
      "src/pwa-register.js",
      "src/site-config.js",
      "src/site-ui.js",
      "src/docs-search.js",
    ]
  ) {
    await assert.rejects(
      () => Deno.stat(new URL(stale, ROOT_URL)),
      Deno.errors.NotFound,
      `Expected stale path "${stale}" to be removed`,
    );
  }
});
