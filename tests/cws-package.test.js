import assert from "node:assert/strict";
import { auditExtensionForCws } from "../scripts/package-cws.js";

const ROOT = new URL("../", import.meta.url);

async function sha256Hex(bytes) {
  const buf = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Parses entry filenames from a ZIP archive's Central Directory.
 * @param {Uint8Array} zip
 * @returns {string[]}
 */
function readZipCentralDirectoryNames(zip) {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let eocdOffset = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  assert.ok(eocdOffset !== -1, "ZIP is missing End of Central Directory record");

  const entryCount = view.getUint16(eocdOffset + 10, true);
  let offset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder();
  const names = [];

  for (let i = 0; i < entryCount; i++) {
    assert.equal(
      view.getUint32(offset, true),
      0x02014b50,
      `Invalid central directory signature at ${offset}`,
    );
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const name = decoder.decode(zip.subarray(offset + 46, offset + 46 + nameLen));
    names.push(name);
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return names;
}

/**
 * Parses a PNG's `IHDR` chunk to return width, height, and colorType.
 * @param {Uint8Array} png
 */
function parsePngIhdr(png) {
  assert.deepEqual(Array.from(png.slice(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
  const type = new TextDecoder().decode(png.slice(12, 16));
  assert.equal(type, "IHDR");
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return {
    width: view.getUint32(16, false),
    height: view.getUint32(20, false),
    bitDepth: png[24],
    colorType: png[25],
  };
}

Deno.test("CWS release ZIP archive exists, matches release-manifest SHA-256, and places manifest.json at root", async () => {
  const releaseManifest = JSON.parse(
    await Deno.readTextFile(new URL("dist/cws/release-manifest.json", ROOT)),
  );
  assert.equal(releaseManifest.version, "1.0.3");
  assert.equal(releaseManifest.zipFile, "dist/cws/shader-avatar-cws-v1.0.3.zip");
  const zipBytes = await Deno.readFile(new URL(releaseManifest.zipFile, ROOT));

  assert.deepEqual(
    Array.from(zipBytes.slice(0, 4)),
    [0x50, 0x4b, 0x03, 0x04],
    "ZIP must start with PK\\x03\\x04",
  );
  assert.equal(zipBytes.length, releaseManifest.zipSizeBytes);
  assert.equal(await sha256Hex(zipBytes), releaseManifest.zipSha256);

  const zipNames = readZipCentralDirectoryNames(zipBytes);
  assert.equal(zipNames.length, releaseManifest.entryCount);
  assert.ok(zipNames.includes("manifest.json"), "manifest.json must be at ZIP root");
  assert.ok(zipNames.includes("options.html"), "options.html must be packaged");
  assert.ok(zipNames.includes("options.js"), "options.js must be packaged");
  assert.ok(zipNames.includes("popup.html"), "popup.html must be packaged");
  assert.ok(zipNames.includes("page-bridge.js"), "page-bridge.js must be packaged");

  for (const name of zipNames) {
    assert.ok(!name.startsWith("extension/"), `Unexpected extension/ prefix in ZIP entry: ${name}`);
    assert.ok(!name.includes(".DS_Store"), `Unexpected .DS_Store in ZIP: ${name}`);
    assert.ok(!name.startsWith("tests/"), `Unexpected tests/ directory in ZIP: ${name}`);
    assert.ok(
      !name.split("/").some((seg) => seg.startsWith(".")),
      `Hidden file found in ZIP: ${name}`,
    );
  }
});

Deno.test("extension/ passes automated Chrome Web Store security & MV3 policy audit", async () => {
  const releaseManifest = JSON.parse(
    await Deno.readTextFile(new URL("dist/cws/release-manifest.json", ROOT)),
  );
  const relFiles = releaseManifest.entries.map((e) => e.path);
  const manifest = await auditExtensionForCws(relFiles);
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, "1.0.3");
  assert.equal(manifest.version_name, "1.0.3");
  assert.equal(manifest.name, "GravatarV2: Real-time Video Avatar");
  assert.equal(manifest.short_name, "GravatarV2");
  assert.equal(manifest.action?.default_title, "GravatarV2");
  assert.ok(
    manifest.description.length <= 132,
    `manifest.description exceeds 132 chars (${manifest.description.length})`,
  );
  assert.match(manifest.description, /Google Meet/i);
  assert.match(manifest.description, /Zoom/i);
  assert.match(manifest.description, /Slack/i);
  assert.match(manifest.description, /Microsoft Teams/i);
  assert.match(manifest.description, /WebRTC/i);
});

Deno.test("store/assets/ PNG graphics satisfy exact Chrome Web Store dimensions and color types", async () => {
  const expected = [
    { path: "store/assets/store-icon-128x128.png", width: 128, height: 128, colorType: 6 },
  ];

  const releaseManifest = JSON.parse(
    await Deno.readTextFile(new URL("dist/cws/release-manifest.json", ROOT)),
  );
  assert.deepEqual(
    releaseManifest.storeAssets.map((a) => a.path),
    expected.map((spec) => spec.path),
  );

  for (const spec of expected) {
    const bytes = await Deno.readFile(new URL(spec.path, ROOT));
    const ihdr = parsePngIhdr(bytes);
    assert.equal(ihdr.width, spec.width, `${spec.path} width mismatch`);
    assert.equal(ihdr.height, spec.height, `${spec.path} height mismatch`);
    assert.equal(ihdr.colorType, spec.colorType, `${spec.path} colorType mismatch`);
    assert.equal(ihdr.bitDepth, 8, `${spec.path} bitDepth must be 8`);
  }

  for (
    const removedPath of [
      "store/assets/promo-small-440x280.png",
      "store/assets/promo-marquee-1400x560.png",
      "store/assets/screenshot-1-voice-orb-1280x800.png",
      "store/assets/screenshot-2-singularity-1280x800.png",
    ]
  ) {
    await assert.rejects(() => Deno.stat(new URL(removedPath, ROOT)), Deno.errors.NotFound);
  }
});

Deno.test("store/ documentation includes privacy policy and CWS submission guide", async () => {
  const privacyMd = await Deno.readTextFile(new URL("store/PRIVACY_POLICY.md", ROOT));
  const privacyHtml = await Deno.readTextFile(new URL("store/privacy-policy.html", ROOT));
  const listingMd = await Deno.readTextFile(new URL("store/STORE_LISTING.md", ROOT));

  assert.match(privacyMd, /GravatarV2/);
  assert.match(privacyMd, /Limited Use/i);
  assert.match(privacyMd, /chrome\.storage\.sync/);
  assert.match(privacyMd, /activeTab/);
  assert.match(privacyMd, /scripting/);
  assert.match(privacyMd, /meet\.google\.com/);
  assert.match(privacyMd, /Custom Call Sites/i);
  assert.match(privacyHtml, /<html\s+lang="en"/);
  assert.match(privacyHtml, /GravatarV2/);
  assert.match(privacyHtml, /Zero Data Collection/i);
  assert.ok(listingMd.includes("GravatarV2: Real-time Video Avatar"));
  assert.match(listingMd, /Google Meet/i);
  assert.match(listingMd, /Zoom/i);
  assert.match(listingMd, /Slack/i);
  assert.match(listingMd, /Microsoft Teams/i);
  assert.match(listingMd, /WebRTC/i);
  assert.match(listingMd, /activeTab/);
  assert.match(listingMd, /scripting/);
  assert.match(listingMd, /meet\.google\.com/);
  assert.match(listingMd, /Custom Call Sites/i);
  assert.ok(listingMd.includes('("GravatarV2")'));
  assert.match(listingMd, /Single Purpose Statement/i);
  assert.match(listingMd, /Reviewer Verification Instructions/i);
  assert.match(listingMd, /dist\/cws\/shader-avatar-cws-v1\.0\.3\.zip/);
});

Deno.test("auditExtensionForCws rejects broad static wildcard patterns in content_scripts[].matches", async () => {
  const baseManifest = {
    manifest_version: 3,
    name: "Shader Avatar",
    description: "Live WebGL2 call avatar.",
    minimum_chrome_version: "111",
    content_security_policy: { extension_pages: "script-src 'self'; object-src 'none'" },
    content_scripts: [
      {
        matches: ["https://meet.google.com/*"],
        js: ["content-script.js"],
        run_at: "document_start",
      },
    ],
  };

  for (const broadPattern of ["https://*/*", "http://*/*", "*://*/*", "<all_urls>"]) {
    const manifest = {
      ...baseManifest,
      content_scripts: [
        {
          matches: [broadPattern],
          js: ["content-script.js"],
          run_at: "document_start",
        },
      ],
    };
    const files = {
      "manifest.json": JSON.stringify(manifest),
      "content-script.js": "export const ok = true;",
    };
    await assert.rejects(
      () => auditExtensionForCws(Object.keys(files), undefined, async (rel) => files[rel]),
      /CWS Audit:.*broad.*wildcard/i,
      `Expected broad pattern ${broadPattern} to be rejected`,
    );
  }
});
