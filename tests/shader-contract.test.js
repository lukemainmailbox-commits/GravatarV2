import assert from "node:assert/strict";
import {
  AVATAR_SHADER_IDS,
  AVATAR_SHADER_META,
  CAMERA_PREP_FRAGMENT_SHADER,
  COMPOSITE_FRAGMENT_SHADER,
  DEFAULT_CUSTOM_FRAGMENT_SHADER,
  DEFAULT_HORIZON_CAMERA,
  HORIZON_FRAGMENT_SHADER,
  SINGULARITY_FRAGMENT_SHADER,
  VERTEX_SHADER,
  VOICE_ORB_FRAGMENT_SHADER,
} from "../src/shaders/avatar-shaders.js";

const htmlPath = new URL("../src/pwa/index.html", import.meta.url);
const html = await Deno.readTextFile(htmlPath);
const css = await Deno.readTextFile(new URL("../src/pwa/styles/site.css", import.meta.url));
const engineSrc = await Deno.readTextFile(new URL("../src/avatar-engine.js", import.meta.url));

const EXTRACTED_SHADERS = {
  "vs": VERTEX_SHADER,
  "fs-horizon": HORIZON_FRAGMENT_SHADER,
  "fs-singularity": SINGULARITY_FRAGMENT_SHADER,
  "fs-voice": VOICE_ORB_FRAGMENT_SHADER,
  "fs-custom": DEFAULT_CUSTOM_FRAGMENT_SHADER,
  "fs-camera-prep": CAMERA_PREP_FRAGMENT_SHADER,
  "fs-composite": COMPOSITE_FRAGMENT_SHADER,
};

function extractScriptById(source, id) {
  if (Object.hasOwn(EXTRACTED_SHADERS, id)) {
    return EXTRACTED_SHADERS[id];
  }
  const re = new RegExp(`<script[^>]*id="${id}"[^>]*>([\\s\\S]*?)<\\/script>`);
  const m = source.match(re);
  assert.ok(m, `Expected <script id="${id}"> in index.html`);
  return m[1];
}

function extractModuleScript(source) {
  const m = source.match(/<script\s+type="module">([\s\S]*?)<\/script>/);
  assert.ok(m, 'Expected <script type="module"> in index.html');
  return m[1];
}

function assertBalancedDelimiters(code, label) {
  const stripped = code
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "");
  let braces = 0;
  let parens = 0;
  for (const ch of stripped) {
    if (ch === "{") braces++;
    else if (ch === "}") braces--;
    else if (ch === "(") parens++;
    else if (ch === ")") parens--;
    assert.ok(braces >= 0, `${label}: unmatched closing brace`);
    assert.ok(parens >= 0, `${label}: unmatched closing paren`);
  }
  assert.equal(braces, 0, `${label}: unbalanced braces (${braces})`);
  assert.equal(parens, 0, `${label}: unbalanced parens (${parens})`);
}

function extractUniformNames(shaderCode) {
  const names = [];
  const re = /uniform\s+\w+\s+(\w+)\s*;/g;
  let m;
  while ((m = re.exec(shaderCode)) !== null) {
    names.push(m[1]);
  }
  return names;
}

Deno.test("index.html has a shared Audio Input Bar outside all shader-specific controls", () => {
  const audioBarIdx = html.indexOf('id="audio-bar"');
  const horizonControlsIdx = html.indexOf('id="controls-horizon"');
  const singularityControlsIdx = html.indexOf('id="controls-singularity"');
  const voiceControlsIdx = html.indexOf('id="controls-voice"');
  const customControlsIdx = html.indexOf('id="controls-custom"');

  assert.ok(audioBarIdx !== -1, "Missing shared #audio-bar element");
  assert.ok(audioBarIdx < horizonControlsIdx, "#audio-bar should sit before #controls-horizon");
  assert.ok(
    audioBarIdx < singularityControlsIdx,
    "#audio-bar should sit before #controls-singularity",
  );
  assert.ok(audioBarIdx < voiceControlsIdx, "#audio-bar should sit before #controls-voice");
  assert.ok(audioBarIdx < customControlsIdx, "#audio-bar should sit before #controls-custom");

  const requiredIds = [
    "mic-btn",
    "tab-audio-btn",
    "audio-device",
    "audio-gain",
    "audio-react",
    "audio-meter",
    "audio-status",
  ];
  for (const id of requiredIds) {
    const matches = html.match(new RegExp(`id="${id}"`, "g")) || [];
    assert.equal(
      matches.length,
      1,
      `Expected exactly one element with id="${id}", found ${matches.length}`,
    );
  }

  assert.match(html, /<canvas[^>]*id="audio-meter"[^>]*>/, "#audio-meter must be a <canvas>");
});

Deno.test("all three fragment shaders declare unified audio uniforms and valid GLSL ES 3.00 structure", () => {
  assert.equal(html.includes('id="fs-mandelbulb"'), false, "fs-mandelbulb must be removed");
  assert.equal(html.includes('id="tab-mandelbulb"'), false, "tab-mandelbulb must be removed");
  assert.equal(
    html.includes('id="controls-mandelbulb"'),
    false,
    "controls-mandelbulb must be removed",
  );
  assert.equal(html.includes('id="fs-techno"'), false, "fs-techno must be removed");
  assert.equal(html.includes('id="tab-techno"'), false, "tab-techno must be removed");
  assert.equal(html.includes('id="controls-techno"'), false, "controls-techno must be removed");

  const requiredUniformDecls = [
    /uniform\s+vec4\s+u_audio\s*;/,
    /uniform\s+float\s+u_beatPulse\s*;/,
    /uniform\s+float\s+u_audioActive\s*;/,
    /uniform\s+float\s+u_audioReact\s*;/,
    /uniform\s+sampler2D\s+u_audioTex\s*;/,
  ];

  for (const id of ["fs-horizon", "fs-singularity", "fs-voice"]) {
    const src = extractScriptById(html, id);
    assert.ok(
      src.trimStart().startsWith("#version 300 es"),
      `${id} must start with #version 300 es`,
    );
    assertBalancedDelimiters(src, id);
    for (const pattern of requiredUniformDecls) {
      assert.match(src, pattern, `${id} is missing uniform matching ${pattern}`);
    }
    assert.match(src, /texture\s*\(\s*u_audioTex/, `${id} must sample u_audioTex`);
    assert.match(src, /u_audioActive/, `${id} must gate effects by u_audioActive`);
  }

  // Sonic Horizon, Singularity, and Voice Orb sample both FFT row (0.25) and waveform row (0.75) and use u_beatPulse
  for (const id of ["fs-horizon", "fs-singularity", "fs-voice"]) {
    const src = extractScriptById(html, id);
    assert.match(
      src,
      /texture\s*\(\s*u_audioTex\s*,\s*vec2\([^\n]*,\s*0\.25\s*\)/,
      `${id} must sample FFT row (0.25)`,
    );
    assert.match(
      src,
      /texture\s*\(\s*u_audioTex\s*,\s*vec2\([^\n]*,\s*0\.75\s*\)/,
      `${id} must sample waveform row (0.75)`,
    );
    assert.match(src, /u_beatPulse/, `${id} must use u_beatPulse`);
  }
});

Deno.test("index.html reuses createAvatarEngine and shared Custom panel modules without duplicating WebGL2 boilerplate", () => {
  const js = extractModuleScript(html);

  assert.match(js, /from\s+["']\.\/src\/audio-analysis\.js["']/);
  assert.match(js, /from\s+["']\.\/src\/audio-capture\.js["']/);
  assert.match(js, /from\s+["']\.\/src\/camera-capture\.js["']/);
  assert.match(js, /from\s+["']\.\/src\/avatar-engine\.js["']/);
  assert.match(js, /from\s+["']\.\/src\/avatar-settings\.js["']/);
  assert.match(js, /from\s+["']\.\/src\/custom-shader-panel\.js["']/);
  assert.match(js, /createAvatarEngine\(/);
  assert.match(js, /createCustomShaderPanel\(/);
  assert.match(js, /bindLlmConfigForm\(/);
  assert.match(js, /createDirectLlmRunner\(/);
  assert.match(js, /serializeAvatarSettings\(/);
  assert.match(js, /parseAvatarSettings\(/);
  assert.equal(
    /function\s+createProgram\s*\(/.test(js),
    false,
    "index.html must not duplicate createProgram()",
  );
  assert.equal(
    /getUniformLocation\s*\(/.test(js),
    false,
    "index.html must not duplicate getUniformLocation()",
  );

  for (
    const [id, progName] of [
      ["fs-horizon", "programs.horizon"],
      ["fs-singularity", "programs.singularity"],
      ["fs-voice", "programs.voice"],
      ["fs-camera-prep", "programs.cameraPrep"],
      ["fs-composite", "programs.composite"],
    ]
  ) {
    const uniforms = extractUniformNames(extractScriptById(html, id));
    for (const u of uniforms) {
      const lookupRe = new RegExp(
        `getUniformLocation\\(\\s*${progName.replace(".", "\\.")}\\s*,\\s*["']${u}["']\\s*\\)`,
      );
      assert.match(
        engineSrc,
        lookupRe,
        `Missing uniform binding for ${u} on ${progName} in src/avatar-engine.js`,
      );
    }
  }

  for (const u of extractUniformNames(extractScriptById(html, "fs-custom"))) {
    const lookupRe = new RegExp(`getUniformLocation\\(\\s*prog\\s*,\\s*["']${u}["']\\s*\\)`);
    assert.match(
      engineSrc,
      lookupRe,
      `Missing custom uniform binding for ${u} in src/avatar-engine.js`,
    );
  }
});

Deno.test("every shader tab and control panel includes its own Sound Reactive option toggle", () => {
  for (const shader of ["horizon", "singularity", "voice", "custom"]) {
    assert.match(html, new RegExp(`data-shader="${shader}"`), `Missing tab button for ${shader}`);
    const panelStart = html.indexOf(`id="controls-${shader}"`);
    assert.ok(panelStart !== -1, `Missing control panel #controls-${shader}`);
    const nextControlIdx = html.indexOf('<div id="controls-', panelStart + 10);
    const nextSectionIdx = html.indexOf('<section class="profile-bar"', panelStart + 10);
    const hintIdx = html.indexOf('class="hint"', panelStart);
    const candidates = [nextControlIdx, nextSectionIdx, hintIdx].filter((n) => n !== -1);
    const panelEnd = Math.min(...candidates);
    const panel = html.slice(panelStart, panelEnd);

    assert.match(
      panel,
      new RegExp(
        `type="checkbox"[^>]*data-audio-toggle="${shader}"|data-audio-toggle="${shader}"[^>]*type="checkbox"`,
      ),
      `${shader} controls must include a Sound Reactive checkbox`,
    );
  }
});

Deno.test("Voice Orb shader dims light intensity on silence only when live audio is active", () => {
  const voiceSrc = extractScriptById(html, "fs-voice");
  assert.match(
    voiceSrc,
    /voicePresence\s*=\s*smoothstep\(/,
    "fs-voice should compute a smooth voicePresence gate",
  );
  assert.match(
    voiceSrc,
    /lightLevel\s*=\s*mix\(\s*1\.0\s*,[\s\S]*?u_audioActive\s*\)/,
    "fs-voice should gate lightLevel dimming exclusively on u_audioActive",
  );
});

Deno.test("index.html supports fullscreen mode with dynamic viewport resizing and F shortcut", () => {
  assert.match(html, /id="fullscreen-btn"/, "Missing #fullscreen-btn button");
  assert.match(css, /\.canvas-frame:fullscreen\b/, "Missing .canvas-frame:fullscreen CSS rule");

  const js = extractModuleScript(html);
  assert.match(js, /requestFullscreen/, "Missing requestFullscreen call");
  assert.match(js, /exitFullscreen/, "Missing exitFullscreen call");
  assert.match(js, /fullscreenchange/, "Missing fullscreenchange event listener");
  assert.match(js, /addEventListener\(\s*["']resize["']/, "Missing resize event listener");
  assert.match(
    js,
    /e\.key\.toLowerCase\(\)\s*===\s*["']f["']/,
    "Missing F keyboard shortcut for fullscreen",
  );
});

Deno.test("Sonic Horizon includes a Midnight Moon nighttime variant", () => {
  const horizonStart = html.indexOf('id="controls-horizon"');
  const horizonEnd = html.indexOf('id="controls-singularity"');
  const horizonControls = html.slice(horizonStart, horizonEnd);
  assert.match(
    horizonControls,
    /<option\s+value="4"[^>]*>[\s\S]*?(Night|Moon)/i,
    '#horizon-palette should include a nighttime variant option (value="4")',
  );

  const horizonSrc = extractScriptById(html, "fs-horizon");
  assert.match(
    horizonSrc,
    /u_palette\s*==\s*4/,
    "fs-horizon should branch on u_palette == 4 for nighttime moon/stars",
  );
});

Deno.test("index.html has a shared optional Camera Layer Bar outside all shader-specific controls", () => {
  const cameraBarIdx = html.indexOf('id="camera-bar"');
  const horizonControlsIdx = html.indexOf('id="controls-horizon"');
  const singularityControlsIdx = html.indexOf('id="controls-singularity"');
  const voiceControlsIdx = html.indexOf('id="controls-voice"');
  const customControlsIdx = html.indexOf('id="controls-custom"');

  assert.ok(cameraBarIdx !== -1, "Missing shared #camera-bar element");
  assert.ok(cameraBarIdx < horizonControlsIdx, "#camera-bar should sit before #controls-horizon");
  assert.ok(
    cameraBarIdx < singularityControlsIdx,
    "#camera-bar should sit before #controls-singularity",
  );
  assert.ok(cameraBarIdx < voiceControlsIdx, "#camera-bar should sit before #controls-voice");
  assert.ok(cameraBarIdx < customControlsIdx, "#camera-bar should sit before #controls-custom");

  const requiredIds = [
    "camera-btn",
    "camera-device",
    "camera-mirror",
    "camera-blur",
    "camera-blend",
    "camera-opacity",
    "camera-status",
  ];
  for (const id of requiredIds) {
    const matches = html.match(new RegExp(`id="${id}"`, "g")) || [];
    assert.equal(
      matches.length,
      1,
      `Expected exactly one element with id="${id}", found ${matches.length}`,
    );
  }
});

Deno.test("every shader control panel includes its own optional Camera Layer toggle", () => {
  for (const shader of ["horizon", "singularity", "voice", "custom"]) {
    const panelStart = html.indexOf(`id="controls-${shader}"`);
    assert.ok(panelStart !== -1, `Missing control panel #controls-${shader}`);
    const nextControlIdx = html.indexOf('<div id="controls-', panelStart + 10);
    const nextSectionIdx = html.indexOf('<section class="profile-bar"', panelStart + 10);
    const hintIdx = html.indexOf('class="hint"', panelStart);
    const candidates = [nextControlIdx, nextSectionIdx, hintIdx].filter((n) => n !== -1);
    const panelEnd = Math.min(...candidates);
    const panel = html.slice(panelStart, panelEnd);

    assert.match(
      panel,
      new RegExp(
        `type="checkbox"[^>]*data-camera-toggle="${shader}"|data-camera-toggle="${shader}"[^>]*type="checkbox"`,
      ),
      `${shader} controls must include a per-shader Camera layer checkbox`,
    );
  }
});

Deno.test("fs-composite shader has valid GLSL ES 3.00 structure and every uniform is bound in src/avatar-engine.js", () => {
  const compositeSrc = extractScriptById(html, "fs-composite");
  assert.ok(
    compositeSrc.trimStart().startsWith("#version 300 es"),
    "fs-composite must start with #version 300 es",
  );
  assertBalancedDelimiters(compositeSrc, "fs-composite");

  assert.match(compositeSrc, /uniform\s+sampler2D\s+u_cameraTex\s*;/);
  assert.match(compositeSrc, /uniform\s+sampler2D\s+u_shaderTex\s*;/);
  assert.match(compositeSrc, /uniform\s+float\s+u_cameraBlur\s*;/);
  assert.match(compositeSrc, /texture\s*\(\s*u_cameraTex/);
  assert.match(compositeSrc, /textureLod\s*\(\s*u_cameraTex/);
  assert.match(compositeSrc, /texture\s*\(\s*u_shaderTex/);

  assert.match(engineSrc, /from\s+["']\.\/camera-gpu\.js["']/);

  const uniforms = extractUniformNames(compositeSrc);
  assert.ok(uniforms.length >= 8, "Expected composite shader uniforms");
  for (const u of uniforms) {
    const lookupRe = new RegExp(
      `getUniformLocation\\(\\s*programs\\.composite\\s*,\\s*["']${u}["']\\s*\\)`,
    );
    assert.match(engineSrc, lookupRe, `Missing uniform binding for ${u} on programs.composite`);
  }
});

Deno.test("avatar engine passes rawDt (not reduced-motion-scaled dt) to analyzer.update()", () => {
  assert.match(
    engineSrc,
    /analyzer\.update\([\s\S]*?,\s*rawDt\s*,?\s*\)/,
    "src/avatar-engine.js should pass rawDt to analyzer.update() so reducedMotion does not slow audio envelopes",
  );
});

Deno.test("CAMERA_PREP_FRAGMENT_SHADER has valid GLSL ES 3.00 structure and required privacy-blur uniforms", () => {
  assert.ok(
    CAMERA_PREP_FRAGMENT_SHADER.trimStart().startsWith("#version 300 es"),
    "CAMERA_PREP_FRAGMENT_SHADER must start with #version 300 es",
  );
  assertBalancedDelimiters(CAMERA_PREP_FRAGMENT_SHADER, "fs-camera-prep");
  assert.match(CAMERA_PREP_FRAGMENT_SHADER, /uniform\s+vec2\s+u_resolution\s*;/);
  assert.match(CAMERA_PREP_FRAGMENT_SHADER, /uniform\s+vec2\s+u_cameraResolution\s*;/);
  assert.match(CAMERA_PREP_FRAGMENT_SHADER, /uniform\s+sampler2D\s+u_cameraTex\s*;/);
  assert.match(CAMERA_PREP_FRAGMENT_SHADER, /uniform\s+float\s+u_cameraMirror\s*;/);
  assert.match(CAMERA_PREP_FRAGMENT_SHADER, /uniform\s+float\s+u_cameraBlur\s*;/);
  assert.match(CAMERA_PREP_FRAGMENT_SHADER, /out\s+vec4\s+fragColor\s*;/);
  assert.match(CAMERA_PREP_FRAGMENT_SHADER, /texture\s*\(\s*u_cameraTex/);
  assert.match(CAMERA_PREP_FRAGMENT_SHADER, /textureLod\s*\(\s*u_cameraTex/);
});

Deno.test("Sonic Horizon shader metadata and camera defaults are exported from single source of truth", () => {
  assert.deepEqual(AVATAR_SHADER_IDS, ["voice", "singularity", "horizon", "custom"]);
  assert.deepEqual(DEFAULT_HORIZON_CAMERA, { x: 0, y: 0, altitude: 1.55 });
  assert.equal(Object.isFrozen(DEFAULT_HORIZON_CAMERA), true);

  const meta = AVATAR_SHADER_META.horizon;
  assert.ok(meta, "AVATAR_SHADER_META.horizon must be defined");
  assert.equal(meta.palettes.length, 5);
  assert.equal(meta.palettes[4], "Midnight Moon (Night)");
  assert.deepEqual(meta.params.speed, { min: 0.2, max: 2.5, step: 0.05, default: 1.0 });
  assert.deepEqual(meta.params.peaks, { min: 0.4, max: 2.2, step: 0.05, default: 1.0 });
  assert.deepEqual(meta.params.palette, { min: 0, max: 4, default: 0 });
});

Deno.test("index.html removes inline fs-horizon script and delegates shader compilation to src/avatar-engine.js", () => {
  assert.equal(
    html.includes('<script id="fs-horizon"'),
    false,
    'index.html must not duplicate inline <script id="fs-horizon">',
  );
  assert.match(
    engineSrc,
    /horizon:\s*createProgram\(\s*gl\s*,\s*VERTEX_SHADER\s*,\s*HORIZON_FRAGMENT_SHADER\s*\)/,
    "src/avatar-engine.js must compile programs.horizon with HORIZON_FRAGMENT_SHADER",
  );
  assert.match(
    engineSrc,
    /custom:\s*createProgram\(\s*gl\s*,\s*VERTEX_SHADER\s*,\s*DEFAULT_CUSTOM_FRAGMENT_SHADER\s*\)/,
    "src/avatar-engine.js must compile programs.custom with DEFAULT_CUSTOM_FRAGMENT_SHADER",
  );
  assert.match(
    engineSrc,
    /cameraPrep:\s*createProgram\(\s*gl\s*,\s*VERTEX_SHADER\s*,\s*CAMERA_PREP_FRAGMENT_SHADER\s*\)/,
    "src/avatar-engine.js must compile programs.cameraPrep with CAMERA_PREP_FRAGMENT_SHADER",
  );
  assert.match(
    extractModuleScript(html),
    /e\.key\s*===\s*["']4["']/,
    "index.html must bind key 4 to Custom tab",
  );
  assert.match(
    extractModuleScript(html),
    /hash\s*===\s*["']#custom["']/,
    "index.html must support #custom hash",
  );
});

Deno.test("index.html wires applyPwaStage with sleeping and repairing guards on generate and repair", () => {
  const js = extractModuleScript(html);
  assert.match(js, /function\s+applyPwaStage\s*\(\s*stage\s*\)/);
  assert.match(js, /current\.status\s*===\s*["']sleeping["']/);
  assert.match(js, /current\.status\s*===\s*["']repairing["']/);
  assert.match(
    js,
    /llmRunner\.generate\(\{[\s\S]*?onStageChange:\s*applyPwaStage/,
    "llmRunner.generate must forward onStageChange: applyPwaStage",
  );
  assert.match(
    js,
    /llmRunner\.repair\(\{[\s\S]*?onStageChange:\s*applyPwaStage/,
    "llmRunner.repair must forward onStageChange: applyPwaStage",
  );
});

Deno.test("index.html binds custom promptModeEl, forwards promptMode, preserves it on activation, and syncs profile export/import", () => {
  const js = extractModuleScript(html);
  assert.match(
    js,
    /promptModeEl:\s*document\.getElementById\("custom-prompt-mode"\)/,
    "index.html must bind #custom-prompt-mode to createCustomShaderPanel",
  );
  assert.match(
    js,
    /llmRunner\.generate\(\{[\s\S]*?promptMode/,
    "index.html must forward promptMode to llmRunner.generate",
  );
  assert.match(
    js,
    /llmRunner\.repair\(\{[\s\S]*?promptMode/,
    "index.html must forward promptMode to llmRunner.repair",
  );
  assert.match(
    js,
    /customMeta\s*=\s*\{\s*\.\.\.customMeta,\s*prompt,\s*title,\s*updatedAt\s*\}/,
    "onShaderActivated must preserve customMeta.promptMode",
  );
  assert.match(
    js,
    /buildEngineSettings[\s\S]*?promptMode:\s*customMeta\.promptMode/,
    "buildEngineSettings must include custom.promptMode",
  );
  assert.match(
    js,
    /applyImportedSettings[\s\S]*?customMeta\s*=\s*\{[\s\S]*?promptMode:\s*next\.custom\.promptMode/,
    "applyImportedSettings must restore customMeta.promptMode",
  );
  assert.match(
    js,
    /customPanel\?\.setPromptMode\(next\.custom\.promptMode\)/,
    "applyImportedSettings must sync customPanel promptMode",
  );
});
