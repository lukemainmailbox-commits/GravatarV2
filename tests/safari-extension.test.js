import assert from "node:assert/strict";
import {
  convertSafariXcodeProject,
  createSafariManifest,
  SAFARI_EXTENSION_VERSION,
} from "../scripts/build-safari.js";

const ROOT = new URL("../", import.meta.url);

async function sha256Hex(bytes) {
  const buf = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

Deno.test("createSafariManifest strips Chrome-only keys and adds Safari 16.4+ settings, Retina icons, and web_accessible_resources", () => {
  const chromeManifest = {
    manifest_version: 3,
    name: "GravatarV2: Real-time Video Avatar",
    short_name: "GravatarV2",
    description:
      "Audio-reactive shader avatars for Google Meet, Zoom, Slack, Microsoft Teams, and all WebRTC-compatible calls (100% local WebGL2).",
    version: "1.0.3",
    version_name: "1.0.3",
    minimum_chrome_version: "111",
    action: { default_title: "GravatarV2" },
    icons: { "16": "icons/icon-16.png", "128": "icons/icon-128.png" },
  };
  const snapshot = structuredClone(chromeManifest);

  const safari = createSafariManifest(chromeManifest);
  assert.deepEqual(chromeManifest, snapshot, "Input manifest must not be mutated");
  assert.equal(safari.name, chromeManifest.name);
  assert.equal(safari.description, chromeManifest.description);
  assert.equal(safari.short_name, chromeManifest.short_name);
  assert.equal(safari.action?.default_title, chromeManifest.action.default_title);
  assert.equal(safari.minimum_chrome_version, undefined);
  assert.equal(safari.version, SAFARI_EXTENSION_VERSION);
  assert.equal(safari.version, "1.0.0");
  assert.equal(safari.version_name, undefined);
  assert.equal(createSafariManifest(chromeManifest, { version: "1.2.3" }).version, "1.2.3");
  for (const badVersion of ["", "1.0.0-beta", 100]) {
    assert.throws(
      () => createSafariManifest(chromeManifest, { version: badVersion }),
      /Invalid Safari extension version/,
    );
  }
  assert.equal(safari.icons["256"], "icons/icon-256.png");
  assert.equal(safari.icons["512"], "icons/icon-512.png");
  assert.equal(safari.browser_specific_settings?.safari?.strict_min_version, "16.4");
  assert.deepEqual(safari.web_accessible_resources, [
    {
      resources: ["page-bridge.js"],
      matches: ["https://*/*", "http://localhost/*", "http://127.0.0.1/*"],
    },
  ]);
});

Deno.test("dist/safari/web-extension/ and release-manifest.json are complete and SHA-256 verified", async () => {
  const releaseManifest = JSON.parse(
    await Deno.readTextFile(new URL("dist/safari/release-manifest.json", ROOT)),
  );
  const manifest = JSON.parse(
    await Deno.readTextFile(new URL("dist/safari/web-extension/manifest.json", ROOT)),
  );

  assert.equal(releaseManifest.version, "1.0.0");
  assert.equal(manifest.version, "1.0.0");
  assert.equal(manifest.manifest_version, 3);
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
  assert.equal(manifest.minimum_chrome_version, undefined);
  assert.equal(manifest.browser_specific_settings?.safari?.strict_min_version, "16.4");
  assert.equal(releaseManifest.entryCount, releaseManifest.entries.length);

  for (const size of [16, 32, 48, 128, 256, 512]) {
    const iconBytes = await Deno.readFile(
      new URL(`dist/safari/web-extension/icons/icon-${size}.png`, ROOT),
    );
    assert.deepEqual(
      Array.from(iconBytes.slice(0, 8)),
      [137, 80, 78, 71, 13, 10, 26, 10],
      `Safari icon-${size}.png must be valid PNG`,
    );
  }

  for (const entry of releaseManifest.entries) {
    const data = await Deno.readFile(new URL(`dist/safari/web-extension/${entry.path}`, ROOT));
    assert.equal(data.length, entry.sizeBytes, `Size mismatch for ${entry.path}`);
    assert.equal(await sha256Hex(data), entry.sha256, `SHA-256 mismatch for ${entry.path}`);
  }
});

Deno.test("content-script.js supports browser || chrome and Safari 16.4-17.x BRIDGE_PING script fallback", async () => {
  const cs = await Deno.readTextFile(new URL("extension/content-script.js", ROOT));
  assert.match(cs, /globalThis\.browser\s*\|\|\s*globalThis\.chrome/);
  assert.match(cs, /BRIDGE_PING/);
  assert.match(cs, /BRIDGE_PONG/);
  assert.match(cs, /ext\.runtime\.getURL\(\s*["']page-bridge\.js["']\s*\)/);
});

Deno.test("generated Safari Xcode project exists with macOS & iOS extension targets", async () => {
  const pbxproj = await Deno.readTextFile(
    new URL("safari/Shader Avatar/Shader Avatar.xcodeproj/project.pbxproj", ROOT),
  );
  assert.match(pbxproj, /Shader Avatar Extension/);
  assert.match(pbxproj, /com\.shaderavatar\.extension/);
});

Deno.test("convertSafariXcodeProject decodes percent-encoded spaces from rootUrl", async () => {
  const mkdirCalls = [];
  const commandCalls = [];

  await convertSafariXcodeProject({
    rootUrl: new URL("file:///tmp/Shader%20Avatar%20Manager/"),
    mkdir: async (path) => {
      mkdirCalls.push(path);
    },
    runCommand: async (command, args) => {
      commandCalls.push({ command, args });
      return { success: true, code: 0, stdout: "", stderr: "" };
    },
  });

  assert.deepEqual(mkdirCalls, ["/tmp/Shader Avatar Manager/safari"]);
  assert.equal(commandCalls.length, 1);
  assert.equal(commandCalls[0].command, "xcrun");
  assert.deepEqual(commandCalls[0].args, [
    "safari-web-extension-converter",
    "/tmp/Shader Avatar Manager/dist/safari/web-extension",
    "--project-location",
    "/tmp/Shader Avatar Manager/safari",
    "--app-name",
    "Shader Avatar",
    "--bundle-identifier",
    "com.shaderavatar.extension",
    "--swift",
    "--copy-resources",
    "--no-open",
    "--no-prompt",
    "--force",
  ]);
});

Deno.test("convertSafariXcodeProject resolves default workspace paths without percent-encoding", async () => {
  const mkdirCalls = [];
  const commandCalls = [];

  await convertSafariXcodeProject({
    mkdir: async (path) => {
      mkdirCalls.push(path);
    },
    runCommand: async (command, args) => {
      commandCalls.push({ command, args });
      return { success: true, code: 0, stdout: "", stderr: "" };
    },
  });

  assert.equal(mkdirCalls.length, 1);
  assert.ok(!mkdirCalls[0].includes("%20"));
  assert.ok(mkdirCalls[0].endsWith("/safari"));
  assert.equal(commandCalls.length, 1);
  assert.equal(commandCalls[0].command, "xcrun");
  assert.ok(!commandCalls[0].args[1].includes("%20"));
  assert.ok(commandCalls[0].args[1].endsWith("/dist/safari/web-extension"));
  assert.equal(commandCalls[0].args[3], mkdirCalls[0]);
});

Deno.test("convertSafariXcodeProject forwards custom overrides and creates custom projectLocation", async () => {
  const mkdirCalls = [];
  const commandCalls = [];

  await convertSafariXcodeProject({
    webExtDir: "/custom/my ext",
    projectLocation: "/custom/xcode out",
    appName: "Custom Avatar",
    bundleIdentifier: "com.example.custom",
    mkdir: async (path) => {
      mkdirCalls.push(path);
    },
    runCommand: async (command, args) => {
      commandCalls.push({ command, args });
      return { success: true, code: 0, stdout: "", stderr: "" };
    },
  });

  assert.deepEqual(mkdirCalls, ["/custom/xcode out"]);
  assert.equal(commandCalls.length, 1);
  assert.deepEqual(commandCalls[0].args, [
    "safari-web-extension-converter",
    "/custom/my ext",
    "--project-location",
    "/custom/xcode out",
    "--app-name",
    "Custom Avatar",
    "--bundle-identifier",
    "com.example.custom",
    "--swift",
    "--copy-resources",
    "--no-open",
    "--no-prompt",
    "--force",
  ]);
});

Deno.test("convertSafariXcodeProject throws with exit code and stderr when converter fails", async () => {
  await assert.rejects(
    () =>
      convertSafariXcodeProject({
        rootUrl: new URL("file:///tmp/Shader%20Avatar%20Manager/"),
        mkdir: async () => {},
        runCommand: async () => ({
          success: false,
          code: 64,
          stdout: "",
          stderr: "Could not find extension",
        }),
      }),
    (err) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /exit 64/);
      assert.match(err.message, /Could not find extension/);
      return true;
    },
  );
});
