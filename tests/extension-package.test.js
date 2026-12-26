import assert from "node:assert/strict";
import { createFirefoxManifest, FIREFOX_MAX_NAME_LENGTH } from "../scripts/build-firefox.js";
import { createSafariManifest } from "../scripts/build-safari.js";
import { STARTER_AVATAR_PROMPTS } from "../src/llm/shader-prompt.js";

const ROOT = new URL("../", import.meta.url);

async function readText(relPath) {
  return await Deno.readTextFile(new URL(relPath, ROOT));
}

Deno.test("extension/manifest.json defines valid MV3 CWS metadata, dual-world HTTPS content scripts, and storage permission", async () => {
  const manifest = JSON.parse(await readText("extension/manifest.json"));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, "1.0.3");
  assert.equal(manifest.version_name, "1.0.3");
  assert.equal(manifest.name, "GravatarV2: Real-time Video Avatar");
  assert.equal(manifest.short_name, "GravatarV2");
  assert.ok(
    manifest.short_name.length <= 12,
    `manifest.short_name exceeds 12 chars (${manifest.short_name.length})`,
  );
  assert.equal(manifest.action?.default_title, "GravatarV2");
  assert.ok(
    manifest.name.length <= FIREFOX_MAX_NAME_LENGTH,
    `manifest.name exceeds Firefox AMO limit of ${FIREFOX_MAX_NAME_LENGTH} chars (${manifest.name.length})`,
  );
  assert.ok(manifest.name.length <= 75, `manifest.name exceeds 75 chars (${manifest.name.length})`);
  assert.ok(
    manifest.description.length <= 132,
    `manifest.description exceeds 132 chars (${manifest.description.length})`,
  );
  assert.match(manifest.description, /Google Meet/i);
  assert.match(manifest.description, /Zoom/i);
  assert.match(manifest.description, /Slack/i);
  assert.match(manifest.description, /Microsoft Teams/i);
  assert.match(manifest.description, /WebRTC/i);
  assert.ok(
    Number(manifest.minimum_chrome_version) >= 111,
    "minimum_chrome_version >= 111 required for world: MAIN",
  );
  assert.match(manifest.content_security_policy?.extension_pages ?? "", /script-src\s+'self'/);
  assert.equal(manifest.options_ui?.page, "options.html");
  assert.deepEqual(manifest.permissions, ["storage", "activeTab", "scripting"]);
  assert.deepEqual(manifest.optional_host_permissions, [
    "https://*/*",
    "http://localhost/*",
    "http://127.0.0.1/*",
  ]);
  assert.equal(manifest.action?.default_popup, "popup.html");
  assert.equal(manifest.background?.service_worker, "background.js");
  assert.equal(manifest.background?.type, "module");

  const expectedMatches = [
    "https://meet.google.com/*",
    "https://*.zoom.us/*",
    "https://app.slack.com/*",
    "https://teams.microsoft.com/*",
    "https://teams.live.com/*",
    "https://*.discord.com/*",
    "https://meet.jit.si/*",
    "https://app.gather.town/*",
    "https://*.webex.com/*",
    "https://*.whereby.com/*",
    "https://webrtc.github.io/*",
    "http://localhost/*",
    "http://127.0.0.1/*",
  ];

  assert.equal(manifest.content_scripts.length, 2);
  const mainScript = manifest.content_scripts.find((c) => c.world === "MAIN");
  const isolatedScript = manifest.content_scripts.find((c) => c.world === "ISOLATED");
  assert.ok(mainScript, "Expected MAIN-world content script");
  assert.ok(isolatedScript, "Expected ISOLATED-world content script");
  assert.deepEqual(mainScript.matches, expectedMatches);
  assert.deepEqual(isolatedScript.matches, expectedMatches);
  assert.deepEqual(mainScript.js, ["page-bridge.js"]);
  assert.deepEqual(isolatedScript.js, ["content-script.js"]);
  assert.equal(mainScript.run_at, "document_start");
  assert.equal(isolatedScript.run_at, "document_start");
  assert.equal(mainScript.all_frames, true);
  assert.equal(isolatedScript.all_frames, true);

  // Verify PNG signatures on icons (16, 32, 48, 128)
  for (const size of [16, 32, 48, 128]) {
    assert.equal(manifest.icons?.[String(size)], `icons/icon-${size}.png`);
    assert.equal(manifest.action?.default_icon?.[String(size)], `icons/icon-${size}.png`);
    const iconBytes = await Deno.readFile(new URL(`extension/icons/icon-${size}.png`, ROOT));
    assert.deepEqual(
      Array.from(iconBytes.slice(0, 8)),
      [137, 80, 78, 71, 13, 10, 26, 10],
      `icon-${size}.png must start with valid PNG signature`,
    );
  }
});

Deno.test("extension/page-bridge.js is valid JS and installs virtual mediaDevices bridge on window", async () => {
  const bundle = await readText("extension/page-bridge.js");
  // Syntax check
  new Function(bundle);

  // Execute in an isolated sandboxed global/window mock
  const posted = [];
  const listeners = new Map();
  const fakeMediaDevices = {
    async enumerateDevices() {
      return [{ deviceId: "default", kind: "videoinput", label: "Built-in Cam" }];
    },
    async getUserMedia() {
      throw new Error("not expected in boot check");
    },
  };

  const fakeWindow = {
    __SHADER_AVATAR_BRIDGE_INSTALLED__: false,
    navigator: { mediaDevices: fakeMediaDevices },
    document: null,
    postMessage(msg) {
      posted.push(msg);
    },
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
    removeEventListener(type) {
      listeners.delete(type);
    },
  };

  const prevWindow = /** @type {any} */ (globalThis).window;
  const prevNav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  try {
    Object.defineProperty(globalThis, "window", {
      value: fakeWindow,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "navigator", {
      value: fakeWindow.navigator,
      configurable: true,
      writable: true,
    });
    (0, eval)(bundle);
  } finally {
    if (prevWindow === undefined) {
      delete /** @type {any} */ (globalThis).window;
    } else {
      Object.defineProperty(globalThis, "window", {
        value: prevWindow,
        configurable: true,
        writable: true,
      });
    }
    if (prevNav) {
      Object.defineProperty(globalThis, "navigator", prevNav);
    }
  }

  assert.equal(fakeWindow.__SHADER_AVATAR_BRIDGE_INSTALLED__, true);
  assert.ok(posted.some((m) => m.type === "SETTINGS_REQUEST"));
  assert.ok(posted.some((m) => m.type === "STATUS_UPDATE" && m.payload.installed === true));

  const devices = await fakeMediaDevices.enumerateDevices();
  assert.ok(devices.some((d) => d.deviceId === "shader-avatar-cam"));
  assert.ok(devices.some((d) => d.deviceId === "shader-avatar-mic"));
});

Deno.test("extension/page-bridge.js does not bundle unused createAudioCaptureController or LLM client code", async () => {
  const bundle = await readText("extension/page-bridge.js");
  assert.equal(
    bundle.includes("createAudioCaptureController"),
    false,
    "extension/page-bridge.js should not bundle dead code from src/audio-capture.js",
  );
  assert.equal(
    bundle.includes("buildProviderRequest"),
    false,
    "extension/page-bridge.js must never bundle src/llm/* code",
  );
  assert.equal(
    bundle.includes("CHARACTER_REFINEMENT_SYSTEM_PROMPT"),
    false,
    "extension/page-bridge.js must never bundle CHARACTER_REFINEMENT_SYSTEM_PROMPT",
  );
  assert.equal(
    bundle.includes("SCENE_REFINEMENT_SYSTEM_PROMPT"),
    false,
    "extension/page-bridge.js must never bundle SCENE_REFINEMENT_SYSTEM_PROMPT",
  );
  assert.equal(
    bundle.includes("CHARACTER_SHADER_SYSTEM_PROMPT"),
    false,
    "extension/page-bridge.js must never bundle CHARACTER_SHADER_SYSTEM_PROMPT",
  );
  assert.equal(
    bundle.includes("SCENE_SHADER_SYSTEM_PROMPT"),
    false,
    "extension/page-bridge.js must never bundle SCENE_SHADER_SYSTEM_PROMPT",
  );
  assert.equal(
    bundle.includes("refineShaderPrompt"),
    false,
    "extension/page-bridge.js must never bundle refineShaderPrompt",
  );
  assert.equal(
    bundle.includes("createCustomShaderPanel"),
    false,
    "extension/page-bridge.js must never bundle createCustomShaderPanel",
  );
  assert.equal(
    bundle.includes("bindLlmConfigForm"),
    false,
    "extension/page-bridge.js must never bundle bindLlmConfigForm",
  );
});

Deno.test("extension/popup.html and popup.css satisfy WCAG 2.2 AA accessibility structure", async () => {
  const popupHtml = await readText("extension/popup.html");
  const popupCss = await readText("extension/popup.css");

  assert.match(popupHtml, /<html\s+lang="en"/);
  assert.match(popupHtml, /<main[^>]*id="popup-main"/);
  assert.match(popupHtml, /<h1\b/);
  assert.match(popupHtml, /id="popup-error"[^>]*role="alert"/);
  assert.match(popupHtml, /id="popup-status"[^>]*role="status"[^>]*aria-live="polite"/);
  assert.match(popupHtml, /role="tablist"/);
  assert.match(popupHtml, /id="tab-voice"[^>]*role="tab"[^>]*aria-controls="panel-voice"/);
  assert.match(
    popupHtml,
    /id="tab-singularity"[^>]*role="tab"[^>]*aria-controls="panel-singularity"/,
  );
  assert.match(popupHtml, /id="tab-horizon"[^>]*role="tab"[^>]*aria-controls="panel-horizon"/);
  assert.match(popupHtml, /id="tab-custom"[^>]*role="tab"[^>]*aria-controls="panel-custom"/);
  assert.match(popupHtml, /id="panel-voice"[^>]*role="tabpanel"[^>]*aria-labelledby="tab-voice"/);
  assert.match(
    popupHtml,
    /id="panel-singularity"[^>]*role="tabpanel"[^>]*aria-labelledby="tab-singularity"/,
  );
  assert.match(
    popupHtml,
    /id="panel-horizon"[^>]*role="tabpanel"[^>]*aria-labelledby="tab-horizon"/,
  );
  assert.match(popupHtml, /id="panel-custom"[^>]*role="tabpanel"[^>]*aria-labelledby="tab-custom"/);

  for (
    const id of [
      "enabled-btn",
      "pause-btn",
      "fullscreen-btn",
      "test-mic-btn",
      "test-tab-audio-btn",
      "test-cam-btn",
      "motion-btn",
    ]
  ) {
    assert.match(popupHtml, new RegExp(`id="${id}"[^>]*aria-pressed=`));
  }
  assert.match(popupHtml, /id="fs-exit-btn"/);
  assert.match(popupHtml, /id="beat-dot"[^>]*aria-hidden="true"/);
  assert.match(popupHtml, /<canvas[^>]*id="audio-meter"[^>]*>/);
  assert.match(popupHtml, /id="audio-level-meter"[^>]*role="progressbar"/);
  assert.match(popupHtml, /id="shortcuts-toggle"/);
  assert.match(popupHtml, /id="audio-gain"[^>]*step="0\.05"/);
  for (const shader of ["voice", "singularity", "horizon", "custom"]) {
    assert.match(
      popupHtml,
      new RegExp(`id="${shader}-audio-toggle"[^>]*data-audio-toggle="${shader}"`),
    );
    assert.match(
      popupHtml,
      new RegExp(`id="${shader}-camera-toggle"[^>]*data-camera-toggle="${shader}"`),
    );
  }
  assert.match(popupHtml, /<option\s+value="4"[^>]*>Midnight Moon \(Night\)<\/option>/);
  assert.match(popupCss, /\.tablist\s*\{[\s\S]*?grid-template-columns:\s*repeat\(2,\s*1fr\)/);
  assert.match(popupCss, /\.preview-frame:fullscreen\b/);

  const controls = [...popupHtml.matchAll(/<(input|select|textarea)\b([^>]*)>/g)];
  assert.ok(controls.length > 0);
  for (const [, tag, attrs] of controls) {
    const idMatch = attrs.match(/\bid="([^"]+)"/);
    assert.ok(idMatch, `Every <${tag}> in popup.html must have an id`);
    const id = idMatch[1];
    const hasAria = /\baria-label="/.test(attrs) || /\baria-labelledby="/.test(attrs);
    const hasLabel = new RegExp(`<label[^>]*\\bfor="${id}"`).test(popupHtml);
    assert.ok(hasAria || hasLabel, `<${tag} id="${id}"> in popup.html is missing a label`);
  }

  assert.match(popupCss, /:focus-visible\s*\{[\s\S]*?outline:/);
  assert.match(popupCss, /@media\s*\(\s*forced-colors:\s*active\s*\)/);
  assert.match(popupCss, /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)/);
});

Deno.test("extension/options.html satisfies WCAG 2.2 AA structure and labels", async () => {
  const optionsHtml = await readText("extension/options.html");
  assert.match(optionsHtml, /<html\s+lang="en"/);
  assert.match(optionsHtml, /<main[^>]*id="options-main"/);
  assert.match(optionsHtml, /<h1\b/);
  assert.match(optionsHtml, /id="options-error"[^>]*role="alert"/);
  assert.match(optionsHtml, /id="options-status"[^>]*role="status"[^>]*aria-live="polite"/);

  const controls = [...optionsHtml.matchAll(/<(input|select)\b([^>]*)>/g)];
  assert.ok(controls.length > 0);
  for (const [, tag, attrs] of controls) {
    const idMatch = attrs.match(/\bid="([^"]+)"/);
    assert.ok(idMatch, `Every <${tag}> in options.html must have an id`);
    const id = idMatch[1];
    const hasAria = /\baria-label="/.test(attrs) || /\baria-labelledby="/.test(attrs);
    const hasLabel = new RegExp(`<label[^>]*\\bfor="${id}"`).test(optionsHtml);
    assert.ok(hasAria || hasLabel, `<${tag} id="${id}"> in options.html is missing a label`);
  }
});

Deno.test("popup.html, popup.css, and options.html provide sticky preview/error, touch-action, Shader Gain, device pickers, level meter, and permissions UI", async () => {
  const popupHtml = await readText("extension/popup.html");
  const popupCss = await readText("extension/popup.css");
  const optionsHtml = await readText("extension/options.html");

  assert.match(popupHtml, /class="popup-sticky-top"/);
  assert.match(popupHtml, /id="preview-frame"/);
  assert.match(popupHtml, /id="preview-paused-badge"/);
  assert.match(popupCss, /\.popup-sticky-top\s*\{[\s\S]*?position:\s*sticky;/);
  assert.match(popupCss, /\.preview-frame\.is-paused/);
  assert.match(popupCss, /\.preview-paused-badge/);
  assert.match(popupCss, /#preview-canvas\s*\{[\s\S]*?touch-action:\s*none;/);
  assert.match(popupHtml, /<label[^>]*for="audio-gain"[^>]*>Shader Gain<\/label>/);
  assert.match(popupHtml, /id="audio-device"/);
  assert.match(popupHtml, /id="cam-device"/);
  assert.match(popupHtml, /id="audio-level-meter"/);
  assert.match(popupHtml, /id="permission-setup-btn"/);
  assert.match(popupHtml, /id="custom-prompt"/);
  assert.match(
    popupHtml,
    /<label[^>]*for="custom-prompt-mode"[^>]*>Avatar Type<\/label>[\s\S]*?<select[^>]*id="custom-prompt-mode"[^>]*>[\s\S]*?<option[^>]*value="character"[^>]*selected[^>]*>Character \/ Avatar<\/option>[\s\S]*?<option[^>]*value="scene"[^>]*>Scene \/ Overlay<\/option>[\s\S]*?<\/select>/,
  );
  assert.equal(popupHtml.includes("Scene / Background"), false);
  assert.match(popupHtml, /id="custom-glsl-editor"/);
  assert.match(optionsHtml, /id="grant-mic-btn"/);
  assert.match(optionsHtml, /id="grant-cam-btn"/);
  assert.match(optionsHtml, /id="grant-site-access-btn"/);
  assert.equal(
    /chrome\.storage/.test(optionsHtml),
    false,
    "options.html should use browser-neutral storage wording",
  );
  assert.match(optionsHtml, /id="llm-setup"/);
  assert.match(optionsHtml, /id="llm-provider-guide"/);
  assert.match(optionsHtml, /id="llm-provider"/);
  assert.match(
    optionsHtml,
    /<option value="gemini">Google Gemini API \(Recommended — Free Tier\)<\/option>/,
  );
  assert.match(optionsHtml, /id="llm-endpoint"/);
  assert.match(optionsHtml, /<label[^>]*for="llm-model-select"[^>]*>Model<\/label>/);
  assert.match(optionsHtml, /id="llm-model-select"/);
  assert.match(optionsHtml, /id="llm-model-custom-row"[^>]*\bhidden\b/);
  assert.match(optionsHtml, /<label[^>]*for="llm-model"[^>]*>Custom Model ID<\/label>/);
  assert.match(optionsHtml, /id="llm-model"[^>]*placeholder="gemini-3\.5-flash-lite"/);
  assert.match(optionsHtml, /id="llm-api-key"[^>]*placeholder="Enter Google Gemini API key"/);
  assert.match(
    optionsHtml,
    /id="llm-usage-status"[^>]*role="status"[^>]*aria-live="polite"/,
  );
  assert.match(
    optionsHtml,
    /id="llm-rate-limit-banner"[^>]*class="llm-limit-banner"[^>]*role="alert"[^>]*\bhidden\b/,
  );
  assert.match(
    popupHtml,
    /id="custom-setup-llm-btn"[^>]*>[\s\S]*Gemini[\s\S]*Ollama[\s\S]*<\/button>/,
  );
  assert.match(popupHtml, /id="custom-gen-status"[^>]*>[\s\S]*Gemini[\s\S]*Ollama[\s\S]*<\/div>/);
  assert.match(popupCss, /\.llm-guide\s*\{/);
  assert.match(popupCss, /\.llm-limit-banner\s*\{/);
  assert.match(popupCss, /\.llm-limit-banner\[hidden\]\s*\{[\s\S]*?display:\s*none;/);
  const ctrlRowMatch = popupCss.match(/\.control-row\s*\{[\s\S]*?display:\s*flex;/);
  const ctrlRowHiddenMatch = popupCss.match(/\.control-row\[hidden\]\s*\{[\s\S]*?display:\s*none;/);
  assert.ok(ctrlRowMatch, "Expected .control-row { display: flex; } in popup.css");
  assert.ok(ctrlRowHiddenMatch, "Expected .control-row[hidden] { display: none; } in popup.css");
  assert.ok(
    ctrlRowHiddenMatch.index > ctrlRowMatch.index,
    ".control-row[hidden] must follow .control-row",
  );
  assert.match(popupCss, /@media\s*\(\s*forced-colors:\s*active\s*\)[\s\S]*?\.llm-guide/);
  assert.match(popupCss, /@media\s*\(\s*forced-colors:\s*active\s*\)[\s\S]*?\.llm-limit-banner/);
  assert.match(optionsHtml, /<option\s+value="horizon">Sonic Horizon<\/option>/);
  assert.match(popupHtml, /id="pause-btn"[^>]*title="Freeze or resume live feed \(P\)"/);
  assert.match(optionsHtml, /id="options-paused"/);
  assert.match(optionsHtml, /<label[^>]*for="options-paused"[^>]*>Freeze Live Feed<\/label>/);
  assert.match(optionsHtml, /id="open-preview-btn"/);
});

Deno.test("extension UI files contain zero inline scripts or innerHTML assignments", async () => {
  const popupHtml = await readText("extension/popup.html");
  const optionsHtml = await readText("extension/options.html");
  const optionsJs = await readText("extension/options.js");
  const popupCtrl = await readText("src/extension/popup-controller.js");

  for (const [name, html] of [["popup.html", popupHtml], ["options.html", optionsHtml]]) {
    assert.equal(
      /<script(?![^>]*\bsrc=)[^>]*>/i.test(html),
      false,
      `${name} must not contain inline <script>`,
    );
  }
  for (const [name, js] of [["options.js", optionsJs], ["popup-controller.js", popupCtrl]]) {
    assert.equal(/\.innerHTML\s*=/.test(js), false, `${name} must not assign innerHTML`);
  }
});

Deno.test("extension error banners default to hidden in HTML and hide when [hidden] is set in popup.css", async () => {
  const popupHtml = await readText("extension/popup.html");
  const optionsHtml = await readText("extension/options.html");
  const popupCss = await readText("extension/popup.css");

  assert.match(
    popupHtml,
    /id="popup-error"[^>]*class="error-banner"[^>]*role="alert"[^>]*\bhidden\b/,
  );
  assert.match(
    optionsHtml,
    /id="options-error"[^>]*class="error-banner"[^>]*role="alert"[^>]*\bhidden\b/,
  );

  const baseRuleMatch = popupCss.match(/\.error-banner\s*\{[\s\S]*?display:\s*flex;/);
  const hiddenRuleMatch = popupCss.match(/\.error-banner\[hidden\]\s*\{[\s\S]*?display:\s*none;/);
  assert.ok(baseRuleMatch, "Expected .error-banner rule with display: flex in popup.css");
  assert.ok(hiddenRuleMatch, "Expected .error-banner[hidden] rule with display: none in popup.css");
  assert.ok(
    hiddenRuleMatch.index > baseRuleMatch.index,
    ".error-banner[hidden] { display: none; } must follow .error-banner { display: flex; }",
  );
});

Deno.test("popup.html and popup.css expose #site-access-bar hidden by default with #site-access-btn", async () => {
  const popupHtml = await readText("extension/popup.html");
  const popupCss = await readText("extension/popup.css");

  assert.match(
    popupHtml,
    /id="site-access-bar"[^>]*class="site-access-bar"[^>]*\bhidden\b[\s\S]*?id="site-access-btn"/,
  );
  const barBaseMatch = popupCss.match(/\.site-access-bar\s*\{[\s\S]*?display:\s*flex;/);
  const barHiddenMatch = popupCss.match(/\.site-access-bar\[hidden\]\s*\{[\s\S]*?display:\s*none;/);
  assert.ok(barBaseMatch, "Expected .site-access-bar { display: flex; } in popup.css");
  assert.ok(barHiddenMatch, "Expected .site-access-bar[hidden] { display: none; } in popup.css");
  assert.ok(
    barHiddenMatch.index > barBaseMatch.index,
    ".site-access-bar[hidden] { display: none; } must follow .site-access-bar",
  );
});

Deno.test("options.html exposes accessible Custom Call Sites controls", async () => {
  const optionsHtml = await readText("extension/options.html");
  assert.match(optionsHtml, /id="custom-sites"/);
  assert.match(optionsHtml, /<label[^>]*for="custom-site-input"/);
  assert.match(optionsHtml, /id="custom-site-input"[^>]*type="url"/);
  assert.match(optionsHtml, /id="add-custom-site-btn"/);
  assert.match(
    optionsHtml,
    /id="custom-sites-status"[^>]*role="status"[^>]*aria-live="polite"/,
  );
  assert.match(optionsHtml, /<ul[^>]*id="custom-sites-list"/);
});

Deno.test("extension manifest name stays identical across all distributions and within Firefox AMO's 45-character limit", async () => {
  const manifest = JSON.parse(await readText("extension/manifest.json"));
  assert.equal(typeof manifest.name, "string");
  assert.ok(manifest.name.trim().length > 0, "manifest.name must not be blank");
  assert.ok(
    manifest.name.length <= FIREFOX_MAX_NAME_LENGTH,
    `manifest.name "${manifest.name}" exceeds Firefox AMO limit of ${FIREFOX_MAX_NAME_LENGTH} chars (${manifest.name.length})`,
  );

  assert.ok(
    manifest.description.length <= 132,
    `manifest.description exceeds 132 chars (${manifest.description.length})`,
  );

  const firefoxManifest = createFirefoxManifest(manifest);
  assert.equal(firefoxManifest.name, manifest.name);
  assert.equal(firefoxManifest.description, manifest.description);
  assert.ok(firefoxManifest.name.length <= FIREFOX_MAX_NAME_LENGTH);
  assert.ok(firefoxManifest.description.length <= 132);

  const safariManifest = createSafariManifest(manifest);
  assert.equal(safariManifest.name, manifest.name);
  assert.equal(safariManifest.description, manifest.description);
  assert.ok(safariManifest.name.length <= FIREFOX_MAX_NAME_LENGTH);
  assert.ok(safariManifest.description.length <= 132);

  const builtFirefox = JSON.parse(await readText("dist/firefox/web-extension/manifest.json"));
  assert.equal(builtFirefox.name, manifest.name);
  assert.equal(builtFirefox.description, manifest.description);
  assert.ok(builtFirefox.name.length <= FIREFOX_MAX_NAME_LENGTH);
  assert.ok(builtFirefox.description.length <= 132);

  const builtSafari = JSON.parse(await readText("dist/safari/web-extension/manifest.json"));
  assert.equal(builtSafari.name, manifest.name);
  assert.equal(builtSafari.description, manifest.description);
  assert.ok(builtSafari.name.length <= FIREFOX_MAX_NAME_LENGTH);
  assert.ok(builtSafari.description.length <= 132);
});

function extractDivBlock(source, openTagRe) {
  const match = openTagRe.exec(source);
  assert.ok(match, `Expected div matching ${openTagRe}`);
  const start = match.index;
  const tagRe = /<\/?div\b[^>]*>/gi;
  tagRe.lastIndex = start;
  let depth = 0;
  let tagMatch;
  while ((tagMatch = tagRe.exec(source)) !== null) {
    if (tagMatch[0].startsWith("</")) {
      depth--;
      if (depth === 0) {
        return source.slice(start, tagMatch.index + tagMatch[0].length);
      }
    } else {
      depth++;
    }
  }
  assert.fail(`Unclosed div matching ${openTagRe}`);
}

function parseChipButtons(block) {
  const chips = [];
  const btnRe = /<button\b([^>]*)>([\s\S]*?)<\/button>/gi;
  let m;
  while ((m = btnRe.exec(block)) !== null) {
    const [, attrs, inner] = m;
    if (!/\bclass="[^"]*\bchip-btn\b[^"]*"/.test(attrs)) continue;
    const promptMatch = attrs.match(/\bdata-prompt="([^"]*)"/);
    const modeMatch = attrs.match(/\bdata-prompt-mode="([^"]*)"/);
    chips.push({
      label: inner.trim(),
      prompt: promptMatch?.[1] ?? null,
      promptMode: modeMatch?.[1] ?? null,
    });
  }
  return chips;
}

Deno.test("extension/popup.html #custom-presets renders labeled Character and Scene groups matching STARTER_AVATAR_PROMPTS and popup.css styles them", async () => {
  const popupHtml = await readText("extension/popup.html");
  const popupCss = await readText("extension/popup.css");

  const presetsBlock = extractDivBlock(popupHtml, /<div\b[^>]*\bid="custom-presets"[^>]*>/i);
  assert.match(
    presetsBlock,
    /^<div\b(?=[^>]*\bclass="preset-chips")(?=[^>]*\brole="group")(?=[^>]*\baria-label="Starter avatar ideas")[^>]*>/i,
  );

  const charGroup = extractDivBlock(
    presetsBlock,
    /<div\b(?=[^>]*\brole="group")(?=[^>]*\baria-labelledby="custom-presets-character-label")[^>]*>/i,
  );
  assert.match(
    charGroup,
    /<span\s+id="custom-presets-character-label"\s+class="preset-group-label">Character<\/span>/,
  );
  assert.deepEqual(
    parseChipButtons(charGroup),
    STARTER_AVATAR_PROMPTS.filter((p) => p.promptMode === "character").map((p) => ({
      label: p.label,
      prompt: p.prompt,
      promptMode: p.promptMode,
    })),
  );

  const sceneGroup = extractDivBlock(
    presetsBlock,
    /<div\b(?=[^>]*\brole="group")(?=[^>]*\baria-labelledby="custom-presets-scene-label")[^>]*>/i,
  );
  assert.match(
    sceneGroup,
    /<span\s+id="custom-presets-scene-label"\s+class="preset-group-label">Scene<\/span>/,
  );
  assert.deepEqual(
    parseChipButtons(sceneGroup),
    STARTER_AVATAR_PROMPTS.filter((p) => p.promptMode === "scene").map((p) => ({
      label: p.label,
      prompt: p.prompt,
      promptMode: p.promptMode,
    })),
  );

  const allChips = parseChipButtons(presetsBlock);
  assert.equal(allChips.length, STARTER_AVATAR_PROMPTS.length);
  assert.deepEqual(
    allChips,
    STARTER_AVATAR_PROMPTS.map((p) => ({
      label: p.label,
      prompt: p.prompt,
      promptMode: p.promptMode,
    })),
  );

  assert.match(popupCss, /\.preset-group\s*\{/);
  assert.match(popupCss, /\.preset-group-label\s*\{/);
  assert.match(popupCss, /\.chip-btn\[data-prompt-mode="character"\]\s*\{/);
  assert.match(popupCss, /\.chip-btn\[data-prompt-mode="scene"\]\s*\{/);
  assert.match(popupCss, /@media\s*\(\s*forced-colors:\s*active\s*\)[\s\S]*?\.chip-btn/);
});
