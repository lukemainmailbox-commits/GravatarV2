import assert from "node:assert/strict";
import { DEFAULT_CUSTOM_FRAGMENT_SHADER } from "../src/shaders/avatar-shaders.js";
import {
  bindLlmConfigForm,
  createCustomShaderPanel,
  createDirectLlmRunner,
  deriveTitleFromPrompt,
  isLlmConfigured,
} from "../src/custom-shader-panel.js";

function makeDoc() {
  return {
    createElement(tag) {
      return makeElement("", tag);
    },
    createTextNode(text) {
      return { nodeType: 3, textContent: String(text) };
    },
  };
}

function makeElement(id, tag = "div", ownerDocument = null) {
  const listeners = new Map();
  const attrs = new Map();
  const children = [];
  return {
    id,
    tagName: tag.toUpperCase(),
    className: "",
    value: "",
    placeholder: "",
    textContent: "",
    disabled: false,
    hidden: false,
    focused: false,
    dataset: {},
    children,
    ownerDocument,
    listenerCount(type) {
      return listeners.get(type)?.size ?? 0;
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    getAttribute(k) {
      return attrs.get(k) ?? null;
    },
    appendChild(child) {
      children.push(child);
      return child;
    },
    replaceChildren(...nodes) {
      children.length = 0;
      children.push(...nodes);
    },
    addEventListener(type, fn) {
      const set = listeners.get(type) ?? new Set();
      set.add(fn);
      listeners.set(type, set);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    async dispatchEvent(type, ev = {}) {
      const eventObj = { type, target: this, ...ev };
      for (const fn of [...(listeners.get(type) ?? [])]) {
        await fn(eventObj);
      }
      return eventObj;
    },
    focus() {
      this.focused = true;
    },
  };
}

function createPanelEnv(overrides = {}) {
  const elements = {
    promptEl: makeElement("custom-prompt", "textarea"),
    promptCountEl: makeElement("custom-prompt-count", "span"),
    presetsEl: makeElement("custom-presets", "div"),
    generateBtn: makeElement("custom-generate-btn", "button"),
    cancelBtn: makeElement("custom-cancel-btn", "button"),
    revertBtn: makeElement("custom-revert-btn", "button"),
    genStatusEl: makeElement("custom-gen-status", "div"),
    setupLlmBtn: makeElement("custom-setup-llm-btn", "button"),
    glslEditorEl: makeElement("custom-glsl-editor", "textarea"),
    applyGlslBtn: makeElement("custom-apply-glsl-btn", "button"),
    resetGlslBtn: makeElement("custom-reset-glsl-btn", "button"),
  };

  let activeGlsl = overrides.initialRecord?.glsl || DEFAULT_CUSTOM_FRAGMENT_SHADER;
  let storedRecord = {
    glsl: "",
    previousGlsl: "",
    prompt: "",
    title: "",
    updatedAt: 0,
    status: "empty",
    ...(overrides.initialRecord ?? {}),
  };
  let storedGen = {
    status: "idle",
    requestId: "",
    attempt: 0,
    error: "",
    candidateGlsl: "",
    prompt: "",
    ...(overrides.initialGenState ?? {}),
  };
  let llmConfig = overrides.initialLlmConfig ?? {
    provider: "openai",
    endpointUrl: "https://api.openai.com/v1",
    model: "gpt-6-luna",
    apiKey: "sk-test",
  };
  const errors = [];
  const activated = [];
  const doc = { activeElement: null };

  const panel = createCustomShaderPanel({
    doc,
    elements,
    initialRecord: storedRecord,
    initialGenState: storedGen,
    initialLlmConfig: llmConfig,
    compileShader(src) {
      if (overrides.compileShader) {
        const res = overrides.compileShader(src);
        if (res.ok) activeGlsl = src ? src.trim() : DEFAULT_CUSTOM_FRAGMENT_SHADER;
        return res;
      }
      activeGlsl = src ? src.trim() : DEFAULT_CUSTOM_FRAGMENT_SHADER;
      return { ok: true, error: null };
    },
    getCompiledShader: () => activeGlsl,
    loadLlmConfig: async () => llmConfig,
    requestGenerate: overrides.requestGenerate ??
      (async () => ({ ok: true, glsl: DEFAULT_CUSTOM_FRAGMENT_SHADER })),
    requestRepair: overrides.requestRepair ?? (async () => ({ ok: false, error: "repair failed" })),
    requestCancel: overrides.requestCancel ?? (async () => ({ ok: true })),
    saveRecord: async (rec) => {
      storedRecord = { ...rec };
      return storedRecord;
    },
    saveGenState: async (st) => {
      storedGen = { ...st };
      return storedGen;
    },
    onShaderActivated: async (payload) => {
      activated.push(payload);
    },
    onSetupLlm: overrides.onSetupLlm,
    showError: (msg) => errors.push(msg),
    configuredIdleText: overrides.configuredIdleText,
    unconfiguredIdleText: overrides.unconfiguredIdleText,
    unconfiguredErrorText: overrides.unconfiguredErrorText,
  });

  panel.syncUI();
  return {
    doc,
    elements,
    panel,
    errors,
    activated,
    getActiveGlsl: () => activeGlsl,
    getStoredRecord: () => storedRecord,
    getStoredGen: () => storedGen,
    setLlmConfig: (cfg) => {
      llmConfig = cfg;
      panel.setLlmConfig(cfg);
    },
  };
}

Deno.test("deriveTitleFromPrompt and isLlmConfigured handle valid and edge inputs", () => {
  assert.equal(deriveTitleFromPrompt("  Neon   fox  "), "Neon fox");
  assert.equal(deriveTitleFromPrompt("   "), "Custom Avatar");
  assert.equal(deriveTitleFromPrompt(""), "Custom Avatar");
  const long = "A".repeat(60);
  assert.equal(deriveTitleFromPrompt(long), `${"A".repeat(45)}...`);

  assert.equal(isLlmConfigured(null), false);
  assert.equal(isLlmConfigured({ provider: "gemini", apiKey: "   " }), false);
  assert.equal(isLlmConfigured({ provider: "gemini", apiKey: "key-1" }), true);
  assert.equal(isLlmConfigured({ provider: "openai", apiKey: "" }), false);
  assert.equal(isLlmConfigured({ provider: "anthropic", apiKey: "ant-1" }), true);
  assert.equal(
    isLlmConfigured({
      provider: "custom",
      endpointUrl: "http://localhost:11434/v1",
      model: "",
      apiKey: "",
    }),
    true,
  );
  assert.equal(
    isLlmConfigured({ provider: "custom", endpointUrl: "", model: "", apiKey: "" }),
    false,
  );
});

Deno.test("bindLlmConfigForm switches defaults without overwriting custom edits, renders safe DOM guideEl, emits onChange, tests connections, and clears key on destroy", async () => {
  const mockDoc = makeDoc();
  const providerEl = makeElement("llm-provider", "select", mockDoc);
  const endpointEl = makeElement("llm-endpoint", "input", mockDoc);
  const modelEl = makeElement("llm-model", "input", mockDoc);
  const apiKeyEl = makeElement("llm-api-key", "input", mockDoc);
  const guideEl = makeElement("llm-provider-guide", "div", mockDoc);
  const testBtn = makeElement("llm-test-btn", "button", mockDoc);
  const clearKeyBtn = makeElement("llm-clear-key-btn", "button", mockDoc);
  const statusEl = makeElement("llm-status", "div", mockDoc);
  Object.defineProperty(guideEl, "innerHTML", {
    configurable: true,
    get() {
      return "";
    },
    set() {
      throw new Error("guideEl must never assign innerHTML");
    },
  });
  const errors = [];
  const changes = [];
  let clearKeyCalls = 0;
  let resolveTest;
  let testCalls = 0;

  const form = bindLlmConfigForm({
    providerEl,
    endpointEl,
    modelEl,
    apiKeyEl,
    guideEl,
    testBtn,
    clearKeyBtn,
    statusEl,
    clearOnDestroy: true,
    onChange: (cfg) => changes.push(cfg),
    onError: (msg) => errors.push(msg),
    onClearKey: () => {
      clearKeyCalls++;
    },
    testConnectionFn: () => {
      testCalls++;
      return new Promise((r) => {
        resolveTest = r;
      });
    },
    initialConfig: { provider: "gemini", apiKey: "secret-123" },
  });

  assert.equal(endpointEl.value, "https://generativelanguage.googleapis.com/v1beta");
  assert.equal(modelEl.value, "gemini-4-hydrogen");
  assert.equal(apiKeyEl.placeholder, "Enter Google Gemini API key");
  assert.equal(guideEl.children[0].tagName, "OL");
  assert.equal(guideEl.children[0].children.length, 3);
  const gemLinks = guideEl.children[1].children.filter((c) => c.tagName === "A");
  assert.equal(gemLinks[0].getAttribute("href"), "https://aistudio.google.com/app/apikey");
  assert.equal(gemLinks[0].getAttribute("target"), "_blank");
  assert.equal(gemLinks[0].getAttribute("rel"), "noopener noreferrer");
  assert.equal(gemLinks[1].getAttribute("href"), "https://aistudio.google.com/rate-limit");
  assert.match(guideEl.children[2].textContent, /Free Tier/i);

  // Switching provider swaps untouched defaults and updates guideEl & onChange
  providerEl.value = "openai";
  await providerEl.dispatchEvent("change");
  assert.equal(endpointEl.value, "https://api.openai.com/v1");
  assert.equal(modelEl.value, "gpt-6-luna");
  assert.equal(apiKeyEl.placeholder, "Enter OpenAI API key");
  assert.equal(
    guideEl.children[1].children[0].getAttribute("href"),
    "https://platform.openai.com/api-keys",
  );
  assert.equal(changes.at(-1)?.provider, "openai");

  providerEl.value = "anthropic";
  await providerEl.dispatchEvent("change");
  assert.equal(modelEl.value, "claude-sonnet-5-6");
  assert.equal(apiKeyEl.placeholder, "Enter Anthropic Claude API key");

  // Custom non-default endpoint survives provider switch
  endpointEl.value = "https://my-proxy.example/v1";
  await endpointEl.dispatchEvent("input");
  assert.equal(changes.at(-1)?.endpointUrl, "https://my-proxy.example/v1");

  providerEl.value = "custom";
  await providerEl.dispatchEvent("change");
  assert.equal(endpointEl.value, "https://my-proxy.example/v1");
  assert.equal(modelEl.value, "qwen2.5-coder");
  assert.equal(apiKeyEl.placeholder, "Optional for local Ollama");
  assert.match(guideEl.children[0].children[0].textContent, /qwen2\.5-coder/);

  // Model & API key input emit onChange
  modelEl.value = "llama3.1";
  await modelEl.dispatchEvent("input");
  assert.equal(changes.at(-1)?.model, "llama3.1");
  apiKeyEl.value = "new-key";
  await apiKeyEl.dispatchEvent("input");
  assert.equal(changes.at(-1)?.apiKey, "new-key");

  // Test Connection guards concurrent clicks
  const pendingClick = testBtn.dispatchEvent("click");
  await testBtn.dispatchEvent("click");
  assert.equal(testCalls, 1);
  assert.equal(testBtn.disabled, true);
  assert.equal(statusEl.textContent, "Testing connection...");
  resolveTest({ ok: true, message: "OK!" });
  await pendingClick;
  assert.equal(testBtn.disabled, false);
  assert.equal(statusEl.textContent, "OK!");

  // Clear API key wipes input, invokes callback, and notifies onChange
  await clearKeyBtn.dispatchEvent("click");
  assert.equal(apiKeyEl.value, "");
  assert.equal(clearKeyCalls, 1);
  assert.equal(changes.at(-1)?.apiKey, "");
  assert.match(statusEl.textContent, /Cleared API key/);

  // destroy() clears key when clearOnDestroy is true and removes listeners
  const countBeforeDestroy = changes.length;
  apiKeyEl.value = "ephemeral-key";
  form.destroy();
  assert.equal(apiKeyEl.value, "");
  assert.equal(providerEl.listenerCount("change"), 0);
  assert.equal(endpointEl.listenerCount("input"), 0);
  assert.equal(modelEl.listenerCount("input"), 0);
  assert.equal(apiKeyEl.listenerCount("input"), 0);
  assert.equal(testBtn.listenerCount("click"), 0);
  assert.equal(clearKeyBtn.listenerCount("click"), 0);
  await apiKeyEl.dispatchEvent("input");
  assert.equal(changes.length, countBeforeDestroy);
});

Deno.test("bindLlmConfigForm tolerates null guideEl and minimal mock without replaceChildren", () => {
  const providerEl = makeElement("llm-provider", "select");
  const formNull = bindLlmConfigForm({ providerEl, guideEl: null });
  formNull.syncPlaceholders("gemini");
  formNull.destroy();

  const minimalGuide = {
    children: [],
    ownerDocument: makeDoc(),
    set textContent(v) {
      if (v === "") this.children.length = 0;
    },
    appendChild(child) {
      this.children.push(child);
    },
  };
  const formMin = bindLlmConfigForm({
    providerEl: makeElement("llm-provider", "select"),
    guideEl: /** @type {any} */ (minimalGuide),
  });
  assert.ok(minimalGuide.children.length > 0);
  formMin.destroy();
});

Deno.test("createDirectLlmRunner retries once on INVALID_GLSL, cancels via AbortController, and appends CORS guidance on network errors", async () => {
  const validGlsl =
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(1.0);}";
  const calls = [];
  const runner = createDirectLlmRunner({
    getConfig: () => ({
      provider: "custom",
      endpointUrl: "http://localhost:11434/v1",
      model: "qwen2.5-coder",
      apiKey: "",
    }),
    async generateShaderFn(params) {
      calls.push(params);
      if (calls.length === 1) {
        return {
          ok: false,
          code: "INVALID_GLSL",
          error: "Missing fragColor",
          rawGlsl: "#version 300 es\nvoid main(){}",
        };
      }
      return { ok: true, glsl: validGlsl, rawText: validGlsl };
    },
    async testConnectionFn() {
      return { ok: false, code: "NETWORK", error: "Network request failed: Failed to fetch" };
    },
  });

  const genRes = await runner.generate({ prompt: "Crystal orb" });
  assert.equal(genRes.ok, true);
  assert.equal(genRes.glsl, validGlsl);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].repairContext.compilerError, "Missing fragColor");

  const testRes = await runner.testConnection();
  assert.equal(testRes.ok, false);
  assert.match(testRes.error, /OLLAMA_ORIGINS/);

  // Cancel aborts active signal
  let capturedSignal = null;
  const abortRunner = createDirectLlmRunner({
    getConfig: () => ({ provider: "openai", apiKey: "sk-x" }),
    generateShaderFn({ signal }) {
      capturedSignal = signal;
      return new Promise(() => {});
    },
  });
  void abortRunner.generate({ prompt: "Fox" });
  assert.equal(capturedSignal.aborted, false);
  abortRunner.cancel();
  assert.equal(capturedSignal.aborted, true);
});

Deno.test("createCustomShaderPanel handles prompt counter, chips, validation, 2-retry repair, revert, cancel, and manual GLSL", async () => {
  const workingGlsl =
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(0.1,0.2,0.3,1.0);}";
  const brokenGlsl =
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=badVar;}";
  const fixedGlsl =
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(0.4,0.8,0.9,1.0);}";

  let repairAttempts = 0;
  let cancelCalls = 0;
  const env = createPanelEnv({
    initialRecord: {
      glsl: workingGlsl,
      previousGlsl: "",
      prompt: "Base",
      title: "Base",
      updatedAt: 1,
      status: "ready",
    },
    compileShader(src) {
      if (src.includes("badVar")) return { ok: false, error: "undeclared badVar" };
      return { ok: true, error: null };
    },
    async requestGenerate() {
      return { ok: true, glsl: brokenGlsl };
    },
    async requestRepair({ attempt }) {
      repairAttempts++;
      if (attempt < 2) return { ok: true, glsl: brokenGlsl };
      return { ok: true, glsl: fixedGlsl };
    },
    async requestCancel() {
      cancelCalls++;
      return { ok: true };
    },
  });

  // Empty prompt reports error and focuses promptEl
  env.elements.promptEl.value = "";
  await env.elements.promptEl.dispatchEvent("input");
  await env.elements.generateBtn.dispatchEvent("click");
  assert.match(env.errors.at(-1), /describe your avatar/i);
  assert.equal(env.elements.promptEl.focused, true);

  // Starter chip populates prompt and counter
  await env.elements.presetsEl.dispatchEvent("click", {
    target: { dataset: { prompt: "Neon glowing fox" }, getAttribute: () => "Neon glowing fox" },
  });
  assert.equal(env.elements.promptEl.value, "Neon glowing fox");
  assert.equal(env.elements.promptCountEl.textContent, "16/500");

  // Unconfigured LLM with no custom shader shows free Gemini BYOK / Ollama idle guidance
  const emptyEnv = createPanelEnv({ initialLlmConfig: { provider: "gemini", apiKey: "" } });
  assert.equal(emptyEnv.elements.setupLlmBtn.hidden, false);
  assert.match(emptyEnv.elements.genStatusEl.textContent, /Google Gemini/i);
  assert.match(emptyEnv.elements.genStatusEl.textContent, /Ollama/i);
  emptyEnv.panel.destroy();

  // Unconfigured LLM with an active shader preserves status and reports setup error on generate
  env.setLlmConfig({ provider: "gemini", apiKey: "" });
  env.panel.syncUI();
  assert.equal(env.elements.genStatusEl.textContent, "Custom AI shader active.");
  await env.elements.generateBtn.dispatchEvent("click");
  assert.equal(env.elements.setupLlmBtn.hidden, false);
  assert.match(env.errors.at(-1), /configure an llm/i);
  assert.match(env.errors.at(-1), /Google Gemini/i);
  assert.match(env.errors.at(-1), /Ollama/i);

  // Configure LLM and run 2-retry GPU compile-error repair loop
  env.setLlmConfig({ provider: "openai", apiKey: "sk-valid" });
  await env.elements.generateBtn.dispatchEvent("click");
  assert.equal(repairAttempts, 2);
  assert.equal(env.getStoredRecord().glsl, fixedGlsl);
  assert.equal(env.getStoredRecord().previousGlsl, workingGlsl);
  assert.equal(env.elements.revertBtn.hidden, false);
  assert.equal(env.elements.generateBtn.disabled, false);
  assert.equal(env.elements.cancelBtn.hidden, true);
  assert.equal(env.elements.glslEditorEl.value, fixedGlsl);

  // Revert restores workingGlsl
  await env.elements.revertBtn.dispatchEvent("click");
  assert.equal(env.getStoredRecord().glsl, workingGlsl);
  assert.equal(env.elements.glslEditorEl.value, workingGlsl);

  // Failed manual Apply GLSL preserves active record
  env.elements.glslEditorEl.value = brokenGlsl;
  await env.elements.applyGlslBtn.dispatchEvent("click");
  assert.match(env.errors.at(-1), /badVar/);
  assert.equal(env.getStoredRecord().glsl, workingGlsl);

  // Exhausting 2 repair retries restores previous working shader
  const hardFailEnv = createPanelEnv({
    initialRecord: {
      glsl: workingGlsl,
      previousGlsl: "",
      prompt: "Base",
      title: "Base",
      updatedAt: 1,
      status: "ready",
    },
    compileShader(src) {
      if (src.includes("badVar")) return { ok: false, error: "still broken" };
      return { ok: true, error: null };
    },
    requestGenerate: async () => ({ ok: true, glsl: brokenGlsl }),
    requestRepair: async () => ({ ok: true, glsl: brokenGlsl }),
  });
  hardFailEnv.elements.promptEl.value = "Broken shader";
  await hardFailEnv.elements.promptEl.dispatchEvent("input");
  await hardFailEnv.elements.generateBtn.dispatchEvent("click");
  assert.match(hardFailEnv.errors.at(-1), /after 2 repair attempts/);
  assert.equal(hardFailEnv.getActiveGlsl(), workingGlsl);
  hardFailEnv.panel.destroy();

  // Cancel button resets busy state
  await env.elements.cancelBtn.dispatchEvent("click");
  assert.equal(cancelCalls, 1);
  assert.equal(env.getStoredGen().status, "idle");

  // Reset Starter clears record glsl and resets editor
  await env.elements.resetGlslBtn.dispatchEvent("click");
  assert.equal(env.getStoredRecord().glsl, "");
  assert.equal(env.elements.glslEditorEl.value, DEFAULT_CUSTOM_FRAGMENT_SHADER);

  // destroy() removes all listeners
  env.panel.destroy();
  assert.equal(env.elements.generateBtn.listenerCount("click"), 0);
  assert.equal(env.elements.applyGlslBtn.listenerCount("click"), 0);
  assert.equal(env.elements.resetGlslBtn.listenerCount("click"), 0);
});

Deno.test("createDirectLlmRunner forwards onStageChange and refinedPrompt through retries and repairs", async () => {
  const validGlsl =
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(1.0);}";
  const brief = "Geometric cyan fox emblem with smooth breathing rim glow.";
  const calls = [];
  const ctorStages = [];
  const callStages = [];

  const runner = createDirectLlmRunner({
    getConfig: () => ({ provider: "openai", apiKey: "sk-test" }),
    onStageChange: (stage) => ctorStages.push(stage),
    async generateShaderFn(params) {
      calls.push(params);
      if (calls.length === 1) {
        params.onStageChange?.("refining");
        params.onStageChange?.("generating");
        return {
          ok: false,
          code: "INVALID_GLSL",
          error: "Missing fragColor",
          rawGlsl: "#version 300 es\nvoid main(){}",
          refinedPrompt: brief,
        };
      }
      return { ok: true, glsl: validGlsl, rawText: validGlsl, refinedPrompt: params.refinedPrompt };
    },
  });

  const genRes = await runner.generate({
    prompt: "Neon fox",
    onStageChange: (stage) => callStages.push(stage),
  });
  assert.equal(genRes.ok, true);
  assert.deepEqual(callStages, ["refining", "generating"]);
  assert.deepEqual(ctorStages, []);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].refinedPrompt, brief);

  await runner.repair({
    prompt: "Neon fox",
    brokenGlsl: "#version 300 es\nvoid main(){}",
    compilerError: "syntax error",
    attempt: 1,
    refinedPrompt: brief,
  });
  assert.equal(calls[2].refinedPrompt, brief);
  assert.equal(calls[2].repairContext.attempt, 1);

  // Constructor-level onStageChange is used when call-level callback is omitted
  const fallbackRunner = createDirectLlmRunner({
    getConfig: () => ({ provider: "openai", apiKey: "sk-test" }),
    onStageChange: (stage) => ctorStages.push(stage),
    async generateShaderFn(params) {
      params.onStageChange?.("refining");
      return { ok: true, glsl: validGlsl, rawText: validGlsl, refinedPrompt: brief };
    },
  });
  await fallbackRunner.generate({ prompt: "Neon fox" });
  assert.deepEqual(ctorStages, ["refining"]);
});

Deno.test("createCustomShaderPanel treats refining as busy and forwards refinedPrompt into repair requests", async () => {
  const brokenGlsl =
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=badVar;}";
  const fixedGlsl =
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(0.4,0.8,0.9,1.0);}";
  const brief = "Crisp fox silhouette with soft cyan breathing rim.";
  const repairCalls = [];

  const env = createPanelEnv({
    initialRecord: {
      glsl: fixedGlsl,
      previousGlsl: fixedGlsl,
      prompt: "Fox",
      title: "Fox",
      updatedAt: 1,
      status: "ready",
    },
    initialGenState: {
      status: "refining",
      requestId: "req-ref-1",
      attempt: 1,
      error: "",
      candidateGlsl: "",
      prompt: "Fox",
    },
    compileShader(src) {
      if (src.includes("badVar")) return { ok: false, error: "undeclared badVar" };
      return { ok: true, error: null };
    },
    async requestGenerate() {
      return { ok: true, glsl: brokenGlsl, refinedPrompt: brief };
    },
    async requestRepair(params) {
      repairCalls.push(params);
      if (params.attempt < 2) {
        return { ok: true, glsl: brokenGlsl };
      }
      return { ok: true, glsl: fixedGlsl };
    },
  });

  assert.equal(env.elements.generateBtn.disabled, true);
  assert.equal(env.elements.generateBtn.textContent, "Refining...");
  assert.equal(env.elements.cancelBtn.hidden, false);
  assert.equal(env.elements.revertBtn.hidden, true);
  assert.equal(env.elements.genStatusEl.textContent, "Refining avatar prompt for GLSL...");

  // Transition back to idle and trigger generate -> 2 repair attempts forwarding refinedPrompt
  env.panel.setGenState({
    status: "idle",
    requestId: "",
    attempt: 0,
    error: "",
    candidateGlsl: "",
    prompt: "Fox",
  });
  env.elements.promptEl.value = "Neon fox";
  await env.elements.promptEl.dispatchEvent("input");
  await env.elements.generateBtn.dispatchEvent("click");

  assert.equal(repairCalls.length, 2);
  assert.equal(repairCalls[0].refinedPrompt, brief);
  assert.equal(repairCalls[1].refinedPrompt, brief);
  env.panel.destroy();
});
