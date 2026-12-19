import assert from "node:assert/strict";

const htmlPath = new URL("../index.html", import.meta.url);
const html = await Deno.readTextFile(htmlPath);

function extractModuleScript(source) {
  const m = source.match(/<script\s+type="module">([\s\S]*?)<\/script>/);
  assert.ok(m, 'Expected <script type="module"> in index.html');
  return m[1];
}

Deno.test("WCAG landmarks, skip link, heading hierarchy, and live regions are present", () => {
  assert.match(html, /<html\s+lang="en"/, "Document must declare lang=\"en\"");
  assert.match(html, /<a[^>]*href="#main-content"[^>]*class="skip-link"/, "Missing skip link to #main-content");
  assert.match(html, /<main[^>]*id="main-content"/, "Missing <main id=\"main-content\"> landmark");
  assert.match(html, /<h1\b/, "Missing top-level <h1> heading");
  assert.match(html, /<footer\b/, "Missing <footer> landmark");

  assert.match(html, /id="error"[^>]*role="alert"/, "#error must have role=\"alert\"");
  assert.match(html, /id="audio-status"[^>]*role="status"[^>]*aria-live="polite"/, "#audio-status must be a polite status live region");
  assert.match(html, /id="camera-status"[^>]*role="status"[^>]*aria-live="polite"/, "#camera-status must be a polite status live region");
  assert.match(html, /id="sr-announce"[^>]*aria-live="polite"/, "Missing polite #sr-announce live region");
});

Deno.test("WAI-ARIA Tabs pattern links tabs to tabpanels with arrow-key roving focus", () => {
  assert.equal(html.includes('id="tab-mandelbulb"'), false, "Mandelbulb tab must be removed");
  assert.equal(html.includes('id="controls-mandelbulb"'), false, "Mandelbulb controls must be removed");
  assert.equal(html.includes('id="tab-techno"'), false, "Techno Tunnel tab must be removed");
  assert.equal(html.includes('id="controls-techno"'), false, "Techno Tunnel controls must be removed");
  const shaders = ["horizon", "singularity", "voice"];
  for (const s of shaders) {
    assert.match(
      html,
      new RegExp(`id="tab-${s}"[^>]*role="tab"[^>]*aria-controls="controls-${s}"`),
      `Tab for ${s} must define id, role="tab", and aria-controls`
    );
    assert.match(
      html,
      new RegExp(`id="controls-${s}"[^>]*role="tabpanel"[^>]*aria-labelledby="tab-${s}"`),
      `Panel for ${s} must define role="tabpanel" and aria-labelledby="tab-${s}"`
    );
  }

  const js = extractModuleScript(html);
  assert.match(js, /ArrowRight/, "Tablist must support ArrowRight navigation");
  assert.match(js, /ArrowLeft/, "Tablist must support ArrowLeft navigation");
  assert.match(js, /tabIndex\s*=\s*isActive\s*\?\s*0\s*:\s*-1/, "Tabs must manage roving tabIndex");
});

Deno.test("Speech recognition (Label in Name), keyboard canvas controls, pause, reduced motion, and shortcut opt-out", () => {
  // Dragon NaturallySpeaking: Fullscreen button includes visible "Fullscreen" text matching accessible name
  assert.match(html, /id="fullscreen-btn"[^>]*>[\s\S]*?Fullscreen[\s\S]*?<\/button>/,
    "#fullscreen-btn must include visible 'Fullscreen' text for speech recognition (WCAG 2.5.3)");

  // Pause / Stop / Hide (WCAG 2.2.2)
  assert.match(html, /id="pause-btn"[^>]*aria-pressed="false"/, "Missing #pause-btn with aria-pressed");

  // Reduced Motion / Photosensitivity safety (WCAG 2.3.1)
  assert.match(html, /id="motion-btn"[^>]*aria-pressed=/, "Missing #motion-btn reduced-motion toggle");

  // Single-character shortcut toggle (WCAG 2.1.4)
  assert.match(html, /id="shortcuts-toggle"[^>]*type="checkbox"|type="checkbox"[^>]*id="shortcuts-toggle"/,
    "Missing #shortcuts-toggle checkbox to disable single-key shortcuts");

  // Toggle buttons expose aria-pressed
  for (const id of ["mic-btn", "tab-audio-btn", "camera-btn", "fullscreen-btn", "pause-btn", "motion-btn"]) {
    assert.match(html, new RegExp(`id="${id}"[^>]*aria-pressed=`), `#${id} must expose aria-pressed`);
  }

  // Canvas is keyboard focusable and labelled (WCAG 2.1.1 & 1.1.1)
  assert.match(html, /<canvas[^>]*id="glcanvas"[^>]*tabindex="0"[^>]*role="img"[^>]*aria-label=/,
    "#glcanvas must have tabindex=\"0\", role=\"img\", and aria-label");

  const js = extractModuleScript(html);
  assert.match(js, /prefers-reduced-motion:\s*reduce/, "JS must detect prefers-reduced-motion");
  assert.match(js, /canvas\.addEventListener\(\s*["']keydown["']/, "Canvas must support keyboard camera navigation");
});

Deno.test("CSS supports 400% reflow (no fixed 800px lock), high-contrast focus-visible, forced-colors, and reduced-motion", () => {
  const styleMatch = html.match(/<style>([\s\S]*?)<\/style>/);
  assert.ok(styleMatch, "Missing <style> block");
  const css = styleMatch[1];

  assert.ok(!/(?<![-\w])width:\s*800px\s*;/.test(css), "Layout must not hardcode fixed width: 800px (breaks WCAG 1.4.10 Reflow)");
  assert.match(css, /max-width:\s*800px/, "Layout containers should use max-width: 800px with fluid width: 100%");
  assert.match(css, /:focus-visible\s*\{[\s\S]*?outline:/, "Missing high-contrast :focus-visible outline rule");
  assert.match(css, /@media\s*\(\s*forced-colors:\s*active\s*\)/, "Missing @media (forced-colors: active) for Windows High Contrast");
  assert.match(css, /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)/, "Missing @media (prefers-reduced-motion: reduce)");
});

Deno.test("every form input and select has an accessible label", () => {
  const controlMatches = [...html.matchAll(/<(input|select)\b([^>]*)>/g)];
  assert.ok(controlMatches.length > 0, "Expected form controls in index.html");

  for (const [, tag, attrs] of controlMatches) {
    const idMatch = attrs.match(/\bid="([^"]+)"/);
    assert.ok(idMatch, `Every <${tag}> must have an id: ${attrs}`);
    const id = idMatch[1];
    const hasAriaLabel = /\baria-label="/.test(attrs) || /\baria-labelledby="/.test(attrs);
    const hasForLabel = new RegExp(`<label[^>]*\\bfor="${id}"`).test(html);
    assert.ok(
      hasAriaLabel || hasForLabel,
      `<${tag} id="${id}"> is missing an associated <label for="${id}"> or aria-label`
    );
  }
});

Deno.test("PWA metadata and header controls expose accessible names, roles, and hidden defaults", () => {
  assert.match(html, /<link\s+rel="manifest"\s+href="\.\/manifest\.webmanifest"/, "Missing manifest link");
  assert.match(html, /<meta\s+name="theme-color"\s+content="#0b0d12"/, "Missing theme-color meta");
  assert.match(html, /id="offline-badge"[^>]*role="status"[^>]*aria-live="polite"[^>]*hidden[^>]*>Offline</,
    "#offline-badge must be a polite status region hidden by default");
  assert.match(html, /id="install-btn"[^>]*hidden[^>]*>Install App</,
    "#install-btn must have matching visible label 'Install App' and be hidden by default");
  assert.match(html, /id="update-btn"[^>]*hidden[^>]*>Reload to update</,
    "#update-btn must have matching visible label 'Reload to update' and be hidden by default");
});
