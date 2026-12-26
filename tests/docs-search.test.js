import assert from "node:assert/strict";
import {
  createDocsSearchController,
  filterDocSections,
  matchesDocQuery,
} from "../src/pwa/docs-search.js";

function createMockElement(initial = {}) {
  const listeners = new Map();
  let focused = 0;
  return {
    id: initial.id ?? "",
    tagName: (initial.tagName ?? "DIV").toUpperCase(),
    value: initial.value ?? "",
    hidden: Boolean(initial.hidden),
    textContent: initial.textContent ?? "",
    dataset: { ...(initial.dataset ?? {}) },
    parentElement: initial.parentElement ?? null,
    getAttribute(name) {
      if (name === "href") return initial.href ?? null;
      if (name === "data-keywords") return initial.dataset?.keywords ?? null;
      return null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    emit(type, event = {}) {
      for (const fn of listeners.get(type) ?? []) {
        fn(event);
      }
    },
    focus() {
      focused++;
    },
    get focusCount() {
      return focused;
    },
    listenerCount(type) {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

function createFixture() {
  const input = createMockElement({ id: "docs-search", tagName: "input" });
  const clearBtn = createMockElement({ id: "docs-search-clear", tagName: "button", hidden: true });
  const resetBtn = createMockElement({ id: "docs-search-reset", tagName: "button" });
  const statusEl = createMockElement({ id: "docs-search-status" });
  const emptyEl = createMockElement({ id: "docs-search-empty", hidden: true });

  const sections = [
    createMockElement({
      id: "getting-started",
      tagName: "section",
      textContent: "Getting Started install pin toolbar icon first call 60s",
      dataset: { keywords: "quickstart setup webrtc" },
    }),
    createMockElement({
      id: "custom-ai",
      tagName: "section",
      textContent: "Custom AI shader generation with local Ollama and auto repair loop",
      dataset: { keywords: "byok gemini openai anthropic glsl" },
    }),
    createMockElement({
      id: "camera-privacy",
      tagName: "section",
      textContent: "Camera layer with hardware-enforced Privacy Blur [TEXTURE3] (100% local?)",
      dataset: { keywords: "webcam blur mirror blend" },
    }),
  ];

  const tocItems = sections.map((sec) => {
    const li = createMockElement({ tagName: "li" });
    const link = createMockElement({
      tagName: "a",
      href: `#${sec.id}`,
      parentElement: li,
      textContent: sec.id,
    });
    return { li, link };
  });

  return {
    input,
    clearBtn,
    resetBtn,
    statusEl,
    emptyEl,
    sections,
    tocItems,
    tocLinks: tocItems.map((item) => item.link),
  };
}

Deno.test("matchesDocQuery and filterDocSections perform case-insensitive multi-term literal matching", () => {
  assert.equal(matchesDocQuery("Custom AI with Ollama auto-repair", "ollama repair"), true);
  assert.equal(matchesDocQuery("Custom AI with Ollama auto-repair", "ollama missing"), false);
  assert.equal(matchesDocQuery("Custom AI", "   "), true);
  assert.equal(matchesDocQuery("Hardware [TEXTURE3] (local?)*", "[texture3] (local?)*"), true);
  assert.equal(matchesDocQuery("Plain text", "([unclosed\\"), false);

  const fixture = createFixture();
  const matched = filterDocSections(fixture.sections, "ollama repair");
  assert.deepEqual(matched.map((s) => s.id), ["custom-ai"]);

  const special = filterDocSections(fixture.sections, "[TEXTURE3] (100% local?)");
  assert.deepEqual(special.map((s) => s.id), ["camera-privacy"]);
});

Deno.test("createDocsSearchController toggles sections, ToC items, status text, clear, and empty reset", () => {
  const f = createFixture();
  const controller = createDocsSearchController({
    input: f.input,
    clearBtn: f.clearBtn,
    resetBtn: f.resetBtn,
    statusEl: f.statusEl,
    emptyEl: f.emptyEl,
    sections: f.sections,
    tocLinks: f.tocLinks,
  });

  assert.equal(f.statusEl.textContent, "Showing all 3 sections");
  assert.equal(f.clearBtn.hidden, true);
  assert.equal(f.emptyEl.hidden, true);

  f.input.value = "ollama repair";
  f.input.emit("input");
  assert.equal(f.sections[0].hidden, true);
  assert.equal(f.sections[1].hidden, false);
  assert.equal(f.sections[2].hidden, true);
  assert.equal(f.tocItems[0].li.hidden, true);
  assert.equal(f.tocItems[1].li.hidden, false);
  assert.equal(f.tocItems[2].li.hidden, true);
  assert.equal(f.clearBtn.hidden, false);
  assert.equal(f.emptyEl.hidden, true);
  assert.equal(f.statusEl.textContent, "Showing 1 of 3 sections");

  f.clearBtn.emit("click");
  assert.equal(f.input.value, "");
  assert.equal(f.input.focusCount, 1);
  assert.equal(f.clearBtn.hidden, true);
  assert.equal(f.statusEl.textContent, "Showing all 3 sections");
  for (const sec of f.sections) assert.equal(sec.hidden, false);
  for (const item of f.tocItems) assert.equal(item.li.hidden, false);

  f.input.value = "no-such-feature-xyz";
  f.input.emit("input");
  assert.equal(f.emptyEl.hidden, false);
  assert.equal(f.statusEl.textContent, 'No sections match "no-such-feature-xyz"');
  for (const sec of f.sections) assert.equal(sec.hidden, true);
  for (const item of f.tocItems) assert.equal(item.li.hidden, true);

  f.resetBtn.emit("click");
  assert.equal(f.input.value, "");
  assert.equal(f.input.focusCount, 2);
  assert.equal(f.emptyEl.hidden, true);
  assert.equal(f.statusEl.textContent, "Showing all 3 sections");
  for (const sec of f.sections) assert.equal(sec.hidden, false);

  controller.destroy();
  assert.equal(f.input.listenerCount("input"), 0);
  assert.equal(f.clearBtn.listenerCount("click"), 0);
  assert.equal(f.resetBtn.listenerCount("click"), 0);
});

Deno.test("createDocsSearchController handles regex characters, whitespace queries, Escape clear, and missing nodes", () => {
  const f = createFixture();
  createDocsSearchController({
    input: f.input,
    clearBtn: null,
    resetBtn: null,
    statusEl: null,
    emptyEl: f.emptyEl,
    sections: f.sections,
    tocLinks: [],
  });

  f.input.value = "   ";
  f.input.emit("input");
  assert.equal(f.emptyEl.hidden, true);
  for (const sec of f.sections) assert.equal(sec.hidden, false);

  f.input.value = "([.*?\\";
  f.input.emit("input");
  assert.equal(f.emptyEl.hidden, false);

  let prevented = false;
  f.input.emit("keydown", {
    key: "Escape",
    preventDefault() {
      prevented = true;
    },
  });
  assert.equal(prevented, true);
  assert.equal(f.input.value, "");
  assert.equal(f.emptyEl.hidden, true);
  for (const sec of f.sections) assert.equal(sec.hidden, false);
});

Deno.test("docs.html #custom-ai keywords cover Gemini BYOK/Ollama/providers and external links use noopener noreferrer", async () => {
  const docsHtml = await Deno.readTextFile(new URL("../src/pwa/docs.html", import.meta.url));
  const sectionMatch = docsHtml.match(/<section\s+id="custom-ai"[^>]*data-keywords="([^"]+)"/);
  assert.ok(sectionMatch, "docs.html missing #custom-ai section with data-keywords");
  const keywords = sectionMatch[1].toLowerCase();
  for (
    const kw of [
      "gemini",
      "gemini-3.5-flash-lite",
      "gemini-3.8-flash",
      "byok",
      "free",
      "ollama",
      "qwen2.5-coder",
      "qwen3-coder",
      "deepseek-r1",
      "openrouter",
      "openai",
      "gpt-5-nano",
      "gpt-5-mini",
      "gpt-6-sol",
      "gpt-6-astra",
      "anthropic",
      "claude",
      "claude-haiku",
      "claude-opus",
      "rate limit",
      "usage",
      "glsl",
      "repair",
      "prompt mode",
      "avatar type",
      "character",
      "scene",
      "background",
      "overlay",
    ]
  ) {
    assert.ok(keywords.includes(kw), `Expected #custom-ai data-keywords to include "${kw}"`);
  }

  const sectionBodyMatch = docsHtml.match(/<section\s+id="custom-ai"[\s\S]*?<\/section>/);
  assert.ok(sectionBodyMatch, "docs.html missing #custom-ai section body");
  assert.ok(
    sectionBodyMatch[0].includes("Character / Avatar"),
    "Expected #custom-ai section to document Character / Avatar",
  );
  assert.ok(
    sectionBodyMatch[0].includes("Scene / Overlay"),
    "Expected #custom-ai section to document Scene / Overlay",
  );
  assert.equal(
    docsHtml.includes("Scene / Background"),
    false,
    "docs.html must not contain legacy Scene / Background label",
  );

  for (const match of docsHtml.matchAll(/<a\b([^>]*href="https:\/\/[^"]+"[^>]*)>/g)) {
    const attrs = match[1];
    assert.match(attrs, /\btarget="_blank"/, `External link missing target="_blank": ${attrs}`);
    assert.match(
      attrs,
      /\brel="noopener noreferrer"/,
      `External link missing rel="noopener noreferrer": ${attrs}`,
    );
  }
});
