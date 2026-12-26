import assert from "node:assert/strict";
import { STARTER_AVATAR_PROMPTS } from "../src/llm/shader-prompt.js";

const ROOT_URL = new URL("../", import.meta.url);
const html = await Deno.readTextFile(new URL("src/pwa/index.html", ROOT_URL));
const docsHtml = await Deno.readTextFile(new URL("src/pwa/docs.html", ROOT_URL));
const privacyHtml = await Deno.readTextFile(new URL("src/pwa/privacy.html", ROOT_URL));
const css = await Deno.readTextFile(new URL("src/pwa/styles/site.css", ROOT_URL));

const PAGES = [
  { name: "index.html", source: html },
  { name: "docs.html", source: docsHtml },
  { name: "privacy.html", source: privacyHtml },
];

function extractModuleScript(source, label = "index.html") {
  const m = source.match(/<script\s+type="module">([\s\S]*?)<\/script>/);
  assert.ok(m, `Expected <script type="module"> in ${label}`);
  return m[1];
}

Deno.test("WCAG landmarks, skip link, primary nav, heading hierarchy, and live regions are present across all pages", () => {
  for (const page of PAGES) {
    assert.match(page.source, /<html\s+lang="en"/, `${page.name} must declare lang="en"`);
    assert.match(
      page.source,
      /<a[^>]*href="#main-content"[^>]*class="skip-link"/,
      `${page.name} missing skip link to #main-content`,
    );
    assert.match(
      page.source,
      /<nav[^>]*aria-label="Primary"/,
      `${page.name} missing primary navigation landmark`,
    );
    assert.match(
      page.source,
      /<main[^>]*id="main-content"/,
      `${page.name} missing <main id="main-content"> landmark`,
    );
    assert.match(page.source, /<h1\b/, `${page.name} missing top-level <h1> heading`);
    assert.match(page.source, /<footer\b/, `${page.name} missing <footer> landmark`);
    assert.match(
      page.source,
      /id="sr-announce"[^>]*aria-live="polite"/,
      `${page.name} missing polite #sr-announce live region`,
    );
  }

  assert.match(html, /id="error"[^>]*role="alert"/, '#error must have role="alert"');
  assert.match(
    html,
    /id="audio-status"[^>]*role="status"[^>]*aria-live="polite"/,
    "#audio-status must be a polite status live region",
  );
  assert.match(
    html,
    /id="camera-status"[^>]*role="status"[^>]*aria-live="polite"/,
    "#camera-status must be a polite status live region",
  );
  assert.match(html, /id="custom-error"[^>]*role="alert"/, '#custom-error must have role="alert"');
  assert.match(
    html,
    /id="custom-gen-status"[^>]*role="status"[^>]*aria-live="polite"/,
    "#custom-gen-status must be a polite status live region",
  );
});

Deno.test("WAI-ARIA Tabs pattern links tabs to tabpanels with arrow-key roving focus", () => {
  assert.equal(html.includes('id="tab-mandelbulb"'), false, "Mandelbulb tab must be removed");
  assert.equal(
    html.includes('id="controls-mandelbulb"'),
    false,
    "Mandelbulb controls must be removed",
  );
  assert.equal(html.includes('id="tab-techno"'), false, "Techno Tunnel tab must be removed");
  assert.equal(
    html.includes('id="controls-techno"'),
    false,
    "Techno Tunnel controls must be removed",
  );
  const shaders = ["horizon", "singularity", "voice", "custom"];
  for (const s of shaders) {
    assert.match(
      html,
      new RegExp(`id="tab-${s}"[^>]*role="tab"[^>]*aria-controls="controls-${s}"`),
      `Tab for ${s} must define id, role="tab", and aria-controls`,
    );
    assert.match(
      html,
      new RegExp(`id="controls-${s}"[^>]*role="tabpanel"[^>]*aria-labelledby="tab-${s}"`),
      `Panel for ${s} must define role="tabpanel" and aria-labelledby="tab-${s}"`,
    );
  }

  const js = extractModuleScript(html);
  assert.match(js, /ArrowRight/, "Tablist must support ArrowRight navigation");
  assert.match(js, /ArrowLeft/, "Tablist must support ArrowLeft navigation");
  assert.match(js, /tabIndex\s*=\s*isActive\s*\?\s*0\s*:\s*-1/, "Tabs must manage roving tabIndex");
});

Deno.test("Speech recognition (Label in Name), keyboard canvas controls, pause, reduced motion, and input-safe shortcuts", () => {
  assert.match(
    html,
    /id="fullscreen-btn"[^>]*>[\s\S]*?Fullscreen[\s\S]*?<\/button>/,
    "#fullscreen-btn must include visible 'Fullscreen' text for speech recognition (WCAG 2.5.3)",
  );
  assert.match(
    html,
    /id="pause-btn"[^>]*aria-pressed="false"/,
    "Missing #pause-btn with aria-pressed",
  );
  assert.match(
    html,
    /id="motion-btn"[^>]*aria-pressed=/,
    "Missing #motion-btn reduced-motion toggle",
  );
  assert.match(
    html,
    /id="shortcuts-toggle"[^>]*type="checkbox"|type="checkbox"[^>]*id="shortcuts-toggle"/,
    "Missing #shortcuts-toggle checkbox to disable single-key shortcuts",
  );

  for (
    const id of [
      "mic-btn",
      "tab-audio-btn",
      "camera-btn",
      "fullscreen-btn",
      "pause-btn",
      "motion-btn",
    ]
  ) {
    assert.match(
      html,
      new RegExp(`id="${id}"[^>]*aria-pressed=`),
      `#${id} must expose aria-pressed`,
    );
  }

  assert.match(
    html,
    /<canvas[^>]*id="glcanvas"[^>]*tabindex="0"[^>]*role="img"[^>]*aria-label=/,
    '#glcanvas must have tabindex="0", role="img", and aria-label',
  );

  const js = extractModuleScript(html);
  assert.match(js, /prefers-reduced-motion:\s*reduce/, "JS must detect prefers-reduced-motion");
  assert.match(
    js,
    /canvas\.addEventListener\(\s*["']keydown["']/,
    "Canvas must support keyboard camera navigation",
  );
  assert.match(js, /["']INPUT["']/, "Single-key shortcut handler must ignore INPUT elements");
  assert.match(js, /["']SELECT["']/, "Single-key shortcut handler must ignore SELECT elements");
  assert.match(js, /["']TEXTAREA["']/, "Single-key shortcut handler must ignore TEXTAREA elements");
});

Deno.test("shared stylesheet supports 400% reflow (no fixed 800px lock), focus-visible, forced-colors, and reduced-motion", () => {
  for (const page of PAGES) {
    assert.match(
      page.source,
      /<link\s+rel="stylesheet"\s+href="\.\/styles\/site\.css"/,
      `${page.name} must link ./styles/site.css`,
    );
  }

  assert.ok(
    !/(?<![-\w])width:\s*800px\s*;/.test(css),
    "Layout must not hardcode fixed width: 800px (breaks WCAG 1.4.10 Reflow)",
  );
  assert.match(
    css,
    /max-width:\s*800px/,
    "Layout containers should use max-width: 800px with fluid width: 100%",
  );
  assert.match(css, /textarea:focus-visible/, "Missing textarea:focus-visible rule");
  assert.match(css, /summary:focus-visible/, "Missing summary:focus-visible rule");
  assert.match(html, /Single-key shortcuts \(1–4, F, P\)/, "Shortcuts label must mention 1–4");
  assert.match(
    css,
    /:focus-visible\s*\{[\s\S]*?outline:/,
    "Missing high-contrast :focus-visible outline rule",
  );
  assert.match(
    css,
    /@media\s*\(\s*forced-colors:\s*active\s*\)/,
    "Missing @media (forced-colors: active) for Windows High Contrast",
  );
  assert.match(
    css,
    /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)/,
    "Missing @media (prefers-reduced-motion: reduce)",
  );
});

Deno.test("every form input, select, and textarea across all pages has an accessible label", () => {
  let totalControls = 0;
  for (const page of PAGES) {
    const controlMatches = [...page.source.matchAll(/<(input|select|textarea)\b([^>]*)>/g)];
    totalControls += controlMatches.length;

    for (const [, tag, attrs] of controlMatches) {
      const idMatch = attrs.match(/\bid="([^"]+)"/);
      assert.ok(idMatch, `${page.name}: every <${tag}> must have an id: ${attrs}`);
      const id = idMatch[1];
      const hasAriaLabel = /\baria-label="/.test(attrs) || /\baria-labelledby="/.test(attrs);
      const hasForLabel = new RegExp(`<label[^>]*\\bfor="${id}"`).test(page.source);
      assert.ok(
        hasAriaLabel || hasForLabel,
        `${page.name}: <${tag} id="${id}"> is missing an associated <label for="${id}"> or aria-label`,
      );
    }
  }
  assert.ok(totalControls > 0, "Expected form controls across site pages");
});

Deno.test("PWA metadata and header controls expose accessible names, roles, and hidden defaults on all pages", () => {
  for (const page of PAGES) {
    assert.match(
      page.source,
      /<link\s+rel="manifest"\s+href="\.\/manifest\.webmanifest"/,
      `${page.name} missing manifest link`,
    );
    assert.match(
      page.source,
      /<meta\s+name="theme-color"\s+content="#0b0d12"/,
      `${page.name} missing theme-color meta`,
    );
    assert.match(
      page.source,
      /id="offline-badge"[^>]*role="status"[^>]*aria-live="polite"[^>]*hidden[^>]*>Offline</,
      `${page.name} #offline-badge must be a polite status region hidden by default`,
    );
    assert.match(
      page.source,
      /id="install-btn"[^>]*hidden[^>]*>Install App</,
      `${page.name} #install-btn must have matching visible label 'Install App' and be hidden by default`,
    );
    assert.match(
      page.source,
      /id="update-btn"[^>]*hidden[^>]*>Reload to update</,
      `${page.name} #update-btn must have matching visible label 'Reload to update' and be hidden by default`,
    );
  }
});

Deno.test("docs.html exposes accessible search, polite live status, empty state, and all required sections", () => {
  assert.match(docsHtml, /id="docs-search"/, "Missing #docs-search input");
  assert.match(
    docsHtml,
    /id="docs-search-status"[^>]*role="status"[^>]*aria-live="polite"/,
    "#docs-search-status must be a polite status live region",
  );
  assert.match(docsHtml, /id="docs-search-empty"/, "Missing #docs-search-empty state");
  assert.match(
    docsHtml,
    /<nav[^>]*aria-label="Documentation sections"/,
    "Missing Documentation sections ToC nav",
  );

  for (
    const sectionId of [
      "getting-started",
      "browsers",
      "avatars",
      "custom-ai",
      "call-modes",
      "camera-privacy",
      "profiles",
      "permissions",
      "shortcuts",
      "troubleshooting",
      "faq",
    ]
  ) {
    assert.match(
      docsHtml,
      new RegExp(`id="${sectionId}"`),
      `docs.html missing section #${sectionId}`,
    );
  }

  for (
    const page of [
      { name: "index.html", source: html },
      { name: "docs.html", source: docsHtml },
    ]
  ) {
    for (
      const forbidden of ["install-local", "Load unpacked", "about:debugging", "build-extension.sh"]
    ) {
      assert.equal(
        page.source.includes(forbidden),
        false,
        `${page.name} must not include local install reference "${forbidden}"`,
      );
    }
  }
});

Deno.test("index.html and site.css expose updated Gemini BYOK setup UI, directional copy, guide mount, and live onChange sync", () => {
  assert.match(html, /<summary>LLM Setup \(Free Gemini BYOK \/ Local Ollama\)<\/summary>/);
  assert.match(
    html,
    /<option value="gemini">Google Gemini API \(Recommended — Free Tier\)<\/option>/,
  );
  assert.match(html, /<label[^>]*for="llm-model-select"[^>]*>Model<\/label>/);
  assert.match(html, /id="llm-model-select"/);
  assert.match(html, /id="llm-model-custom-row"[^>]*\bhidden\b/);
  assert.match(html, /<label[^>]*for="llm-model"[^>]*>Custom Model ID<\/label>/);
  assert.match(html, /id="llm-model"[^>]*placeholder="gemini-3\.5-flash-lite"/);
  assert.match(html, /id="llm-api-key"[^>]*placeholder="Enter Google Gemini API key"/);
  assert.match(
    html,
    /id="llm-usage-status"[^>]*role="status"[^>]*aria-live="polite"/,
  );
  assert.match(
    html,
    /id="llm-rate-limit-banner"[^>]*class="llm-limit-banner"[^>]*role="alert"[^>]*\bhidden\b/,
  );
  assert.match(
    html,
    /id="custom-llm-details"[\s\S]*?id="llm-provider-guide"[\s\S]*?<\/details>/,
  );
  assert.equal(html.includes("Expand LLM Setup above"), false);
  assert.ok(html.includes("Expand LLM Setup below"));

  const js = extractModuleScript(html);
  assert.match(js, /guideEl:\s*document\.getElementById\("llm-provider-guide"\)/);
  assert.match(js, /modelSelectEl:\s*document\.getElementById\("llm-model-select"\)/);
  assert.match(js, /modelCustomRowEl:\s*document\.getElementById\("llm-model-custom-row"\)/);
  assert.match(js, /usageEl:\s*document\.getElementById\("llm-usage-status"\)/);
  assert.match(js, /limitBannerEl:\s*document\.getElementById\("llm-rate-limit-banner"\)/);
  assert.match(js, /syncUsage\(getSessionLlmUsage\(\)\)/);
  assert.match(js, /llm-model-select"\)\?\.focus\(\)/);
  assert.match(js, /onChange:\s*\(cfg\)\s*=>\s*\{[\s\S]*?customPanel\?\.setLlmConfig\(cfg\)/);
  assert.match(
    html,
    /<label[^>]*for="custom-prompt-mode"[^>]*>Avatar Type<\/label>[\s\S]*?<select[^>]*id="custom-prompt-mode"[^>]*>[\s\S]*?<option[^>]*value="character"[^>]*selected[^>]*>Character \/ Avatar<\/option>[\s\S]*?<option[^>]*value="scene"[^>]*>Scene \/ Overlay<\/option>[\s\S]*?<\/select>/,
  );
  assert.equal(html.includes("Scene / Background"), false);

  assert.match(css, /\.llm-guide\s*\{/);
  assert.match(css, /\.llm-limit-banner\s*\{/);
  assert.match(css, /\.llm-limit-banner\[hidden\]\s*\{[\s\S]*?display:\s*none;/);
  assert.match(css, /@media\s*\(\s*forced-colors:\s*active\s*\)[\s\S]*?\.llm-guide/);
  assert.match(css, /@media\s*\(\s*forced-colors:\s*active\s*\)[\s\S]*?\.llm-limit-banner/);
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

Deno.test("index.html #custom-presets renders labeled Character and Scene groups matching STARTER_AVATAR_PROMPTS and site.css styles them", () => {
  const presetsBlock = extractDivBlock(html, /<div\b[^>]*\bid="custom-presets"[^>]*>/i);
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

  assert.match(css, /\.preset-group\s*\{/);
  assert.match(css, /\.preset-group-label\s*\{/);
  assert.match(css, /\.chip-btn\[data-prompt-mode="character"\]\s*\{/);
  assert.match(css, /\.chip-btn\[data-prompt-mode="scene"\]\s*\{/);
  assert.match(css, /@media\s*\(\s*forced-colors:\s*active\s*\)[\s\S]*?\.chip-btn/);
});
