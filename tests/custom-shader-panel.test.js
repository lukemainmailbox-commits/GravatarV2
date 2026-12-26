import assert from "node:assert/strict";
import { DEFAULT_CUSTOM_FRAGMENT_SHADER } from "../src/shaders/avatar-shaders.js";
import { CUSTOM_MODEL_OPTION_VALUE } from "../src/llm/shader-llm-client.js";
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
    promptModeEl: overrides.omitPromptModeEl ? null : makeElement("custom-prompt-mode", "select"),
    generateBtn: makeElement("custom-generate-btn", "button"),
    cancelBtn: makeElement("custom-cancel-btn", "button"),
    revertBtn: makeElement("custom-revert-btn", "button"),
    genStatusEl: makeElement("custom-gen-status", "div"),
    setupLlmBtn: makeElement("custom-setup-llm-btn", "button"),
    glslEditorEl: makeElement("custom-glsl-editor", "textarea"),
    applyGlslBtn: makeElement("custom-apply-glsl-btn", "button"),
    resetGlslBtn: makeElement("custom-reset-glsl-btn", "button"),
  };

  if (typeof overrides.setupLlmBtnText === "string") {
    elements.setupLlmBtn.textContent = overrides.setupLlmBtnText;
  }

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
    initialPromptMode: overrides.initialPromptMode,
    onPromptModeChange: overrides.onPromptModeChange,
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
  assert.equal(modelEl.value, "gemini-3.5-flash-lite");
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
  assert.equal(modelEl.value, "claude-haiku-5-5");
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

Deno.test("bindLlmConfigForm renders endpoint-specific model dropdown safely, handles preset/custom/OpenRouter switching, usage readout, and rate-limit fallback buttons", async () => {
  const mockDoc = makeDoc();
  const providerEl = makeElement("llm-provider", "select", mockDoc);
  const endpointEl = makeElement("llm-endpoint", "input", mockDoc);
  const modelSelectEl = makeElement("llm-model-select", "select", mockDoc);
  const modelCustomRowEl = makeElement("llm-model-custom-row", "div", mockDoc);
  const modelEl = makeElement("llm-model", "input", mockDoc);
  const apiKeyEl = makeElement("llm-api-key", "input", mockDoc);
  const usageEl = makeElement("llm-usage-status", "div", mockDoc);
  const limitBannerEl = makeElement("llm-rate-limit-banner", "div", mockDoc);

  for (const guarded of [modelSelectEl, limitBannerEl]) {
    Object.defineProperty(guarded, "innerHTML", {
      configurable: true,
      get() {
        return "";
      },
      set() {
        throw new Error(`${guarded.id} must never assign innerHTML`);
      },
    });
  }

  const changes = [];
  const form = bindLlmConfigForm({
    providerEl,
    endpointEl,
    modelSelectEl,
    modelCustomRowEl,
    modelEl,
    apiKeyEl,
    usageEl,
    limitBannerEl,
    onChange: (cfg) => changes.push(cfg),
    initialConfig: { provider: "gemini", apiKey: "k" },
  });

  // Populates Gemini presets + final Custom model… option; custom row hidden
  assert.equal(modelSelectEl.children.at(-1)?.value, CUSTOM_MODEL_OPTION_VALUE);
  assert.equal(modelSelectEl.value, "gemini-3.5-flash-lite");
  assert.equal(modelEl.value, "gemini-3.5-flash-lite");
  assert.equal(modelCustomRowEl.hidden, true);
  assert.equal(limitBannerEl.hidden, true);
  assert.match(usageEl.textContent, /Session requests:\s*0/);

  // Selecting another preset updates modelEl, keeps custom row hidden, and emits onChange
  modelSelectEl.value = "gemini-3.8-flash";
  await modelSelectEl.dispatchEvent("change");
  assert.equal(modelEl.value, "gemini-3.8-flash");
  assert.equal(modelCustomRowEl.hidden, true);
  assert.equal(changes.at(-1)?.model, "gemini-3.8-flash");

  // Switching provider while a non-default preset is active swaps cleanly to new default
  providerEl.value = "openai";
  await providerEl.dispatchEvent("change");
  assert.equal(modelSelectEl.value, "gpt-6-luna");
  assert.equal(modelEl.value, "gpt-6-luna");
  assert.equal(modelCustomRowEl.hidden, true);

  // Selecting Custom model… reveals custom row and focuses modelEl
  modelSelectEl.value = CUSTOM_MODEL_OPTION_VALUE;
  await modelSelectEl.dispatchEvent("change");
  assert.equal(modelCustomRowEl.hidden, false);
  assert.equal(modelEl.focused, true);

  // Blank custom model falls back to endpoint default in readConfig()
  modelEl.value = "   ";
  assert.equal(form.readConfig().model, "gpt-6-luna");

  // User-typed custom model survives provider switches
  modelEl.value = "my-custom-model";
  await modelEl.dispatchEvent("input");
  providerEl.value = "custom";
  await providerEl.dispatchEvent("change");
  assert.equal(modelSelectEl.value, CUSTOM_MODEL_OPTION_VALUE);
  assert.equal(modelCustomRowEl.hidden, false);
  assert.equal(modelEl.value, "my-custom-model");

  // syncForm matches saved non-preset model as Custom model…
  form.syncForm({ provider: "openai", model: "gpt-4.1-mini", apiKey: "k" });
  assert.equal(modelSelectEl.value, CUSTOM_MODEL_OPTION_VALUE);
  assert.equal(modelCustomRowEl.hidden, false);
  assert.equal(modelEl.value, "gpt-4.1-mini");

  // syncForm preserves explicitly saved active higher-tier presets
  form.syncForm({ provider: "gemini", model: "gemini-4-hydrogen", apiKey: "k" });
  assert.equal(modelSelectEl.value, "gemini-4-hydrogen");
  assert.equal(modelCustomRowEl.hidden, true);
  form.syncForm({ provider: "anthropic", model: "claude-sonnet-5-6", apiKey: "k" });
  assert.equal(modelSelectEl.value, "claude-sonnet-5-6");
  assert.equal(modelCustomRowEl.hidden, true);

  // OpenRouter endpoint detection swaps untouched preset cleanly without clobbering custom models
  form.syncForm({ provider: "custom", endpointUrl: "http://localhost:11434/v1", apiKey: "" });
  assert.equal(modelSelectEl.value, "qwen2.5-coder");
  endpointEl.value = "https://openrouter.ai/api/v1";
  await endpointEl.dispatchEvent("input");
  assert.equal(modelSelectEl.value, "google/gemini-3.5-flash-lite");
  assert.equal(modelEl.value, "google/gemini-3.5-flash-lite");
  assert.equal(modelCustomRowEl.hidden, true);

  modelSelectEl.value = CUSTOM_MODEL_OPTION_VALUE;
  await modelSelectEl.dispatchEvent("change");
  modelEl.value = "   ";
  assert.equal(form.readConfig().model, "google/gemini-3.5-flash-lite");

  modelEl.value = "openrouter/custom-model";
  await modelEl.dispatchEvent("input");
  endpointEl.value = "http://localhost:11434/v1";
  await endpointEl.dispatchEvent("input");
  assert.equal(modelSelectEl.value, CUSTOM_MODEL_OPTION_VALUE);
  assert.equal(modelEl.value, "openrouter/custom-model");

  // High session request count without canonical limit never shows limit banner
  form.syncForm({ provider: "gemini", model: "gemini-3.5-flash-lite", apiKey: "k" });
  form.syncUsage({
    totalRequests: 25,
    byModel: [
      {
        provider: "gemini",
        model: "gemini-3.5-flash-lite",
        requests: 25,
        succeeded: 25,
        rateLimited: 0,
        lastStatus: "ok",
        lastLimitReason: null,
        retryAfterSeconds: null,
        lastRequestAt: 1,
      },
    ],
    lastRateLimited: null,
  });
  assert.match(usageEl.textContent, /25 on gemini-3\.5-flash-lite/);
  assert.equal(limitBannerEl.hidden, true);

  // Canonical rate limit on currently selected model reveals banner with up to 2 fallback buttons
  form.syncUsage({
    totalRequests: 4,
    byModel: [
      {
        provider: "gemini",
        model: "gemini-3.5-flash-lite",
        requests: 3,
        succeeded: 2,
        rateLimited: 1,
        lastStatus: "rate_limited",
        lastLimitReason: "Rate limit exceeded (429): quota",
        retryAfterSeconds: 30,
        lastRequestAt: 2,
      },
      {
        provider: "openai",
        model: "gpt-6-luna",
        requests: 1,
        succeeded: 1,
        rateLimited: 0,
        lastStatus: "ok",
        lastLimitReason: null,
        retryAfterSeconds: null,
        lastRequestAt: 1,
      },
    ],
    lastRateLimited: {
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
      reason: "Rate limit exceeded (429): quota",
      retryAfterSeconds: 30,
      at: 2,
    },
  });
  assert.equal(limitBannerEl.hidden, false);
  const actionsWrap = limitBannerEl.children.find((c) =>
    c.className === "llm-limit-banner-actions"
  );
  assert.ok(actionsWrap);
  const switchBtns = actionsWrap.children.filter((c) => c.tagName === "BUTTON");
  assert.equal(switchBtns.length, 2);
  assert.match(switchBtns[0].textContent, /gemini-3\.8-flash/);
  assert.match(switchBtns[1].textContent, /gemini-4-hydrogen/);

  // Clicking a fallback button switches model, hides banner, and emits onChange
  const countBeforeSwitch = changes.length;
  await switchBtns[0].dispatchEvent("click");
  assert.equal(modelSelectEl.value, "gemini-3.8-flash");
  assert.equal(modelEl.value, "gemini-3.8-flash");
  assert.equal(limitBannerEl.hidden, true);
  assert.equal(changes.length, countBeforeSwitch + 1);
  assert.equal(changes.at(-1)?.model, "gemini-3.8-flash");

  // All presets rate-limited shows provider/custom-model guidance instead of broken buttons
  form.syncUsage({
    totalRequests: 10,
    byModel: [
      "gemini-3.5-flash-lite",
      "gemini-3.8-flash",
      "gemini-4-hydrogen",
      "gemini-4-neon",
      "gemini-4-carbon",
    ].map((model) => ({
      provider: "gemini",
      model,
      requests: 2,
      succeeded: 0,
      rateLimited: 2,
      lastStatus: "rate_limited",
      lastLimitReason: "Rate limit exceeded (429)",
      retryAfterSeconds: null,
      lastRequestAt: 3,
    })),
    lastRateLimited: null,
  });
  assert.equal(limitBannerEl.hidden, false);
  const allLimitedBtns = limitBannerEl.children
    .flatMap((c) => c.children ?? [])
    .filter((c) => c.tagName === "BUTTON");
  assert.equal(allLimitedBtns.length, 0);
  assert.match(
    limitBannerEl.children.map((c) => c.textContent).join(" "),
    /Ollama|another provider|custom model/i,
  );

  // destroy() removes listeners cleanly (re-render with active button first)
  form.syncUsage({
    totalRequests: 1,
    byModel: [
      {
        provider: "gemini",
        model: "gemini-3.8-flash",
        requests: 1,
        succeeded: 0,
        rateLimited: 1,
        lastStatus: "rate_limited",
        lastLimitReason: "429",
        retryAfterSeconds: null,
        lastRequestAt: 4,
      },
    ],
    lastRateLimited: null,
  });
  const liveBtn = limitBannerEl.children
    .find((c) => c.className === "llm-limit-banner-actions")
    ?.children.find((c) => c.tagName === "BUTTON");
  assert.ok(liveBtn);
  form.destroy();
  assert.equal(modelSelectEl.listenerCount("change"), 0);
  assert.equal(liveBtn.listenerCount("click"), 0);
});

Deno.test("bindLlmConfigForm tolerates null dropdown/usage/banner elements and minimal mocks without replaceChildren", () => {
  const minimalSelect = {
    value: "",
    children: [],
    ownerDocument: makeDoc(),
    set textContent(v) {
      if (v === "") this.children.length = 0;
    },
    appendChild(child) {
      this.children.push(child);
    },
  };
  const minimalBanner = {
    hidden: true,
    children: [],
    ownerDocument: makeDoc(),
    set textContent(v) {
      if (v === "") this.children.length = 0;
    },
    appendChild(child) {
      this.children.push(child);
    },
  };
  const form = bindLlmConfigForm({
    providerEl: makeElement("llm-provider", "select"),
    modelSelectEl: /** @type {any} */ (minimalSelect),
    modelCustomRowEl: null,
    usageEl: null,
    limitBannerEl: /** @type {any} */ (minimalBanner),
  });
  assert.ok(minimalSelect.children.length > 0);
  form.syncUsage({
    totalRequests: 1,
    byModel: [
      {
        provider: "gemini",
        model: "gemini-3.5-flash-lite",
        requests: 1,
        succeeded: 0,
        rateLimited: 1,
        lastStatus: "rate_limited",
        lastLimitReason: "429",
        retryAfterSeconds: null,
        lastRequestAt: 1,
      },
    ],
    lastRateLimited: null,
  });
  assert.equal(minimalBanner.hidden, false);
  form.destroy();
});

Deno.test("createCustomShaderPanel surfaces canonical rate-limit CTA, passes context to onSetupLlm, and clears on model switch or success", async () => {
  const setupCalls = [];
  let mode = "rate-limit-gen";
  const brokenGlsl =
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=badVar;}";
  const validGlsl =
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(0.1,0.5,0.9,1.0);}";

  const env = createPanelEnv({
    setupLlmBtnText: "Configure LLM",
    initialLlmConfig: {
      provider: "gemini",
      endpointUrl: "https://generativelanguage.googleapis.com/v1beta",
      model: "gemini-3.5-flash-lite",
      apiKey: "gem-key",
    },
    compileShader(src) {
      if (src.includes("badVar")) return { ok: false, error: "badVar undeclared" };
      return { ok: true, error: null };
    },
    onSetupLlm: (ctx) => setupCalls.push(ctx),
    async requestGenerate() {
      if (mode === "rate-limit-gen") {
        return {
          ok: false,
          code: "RATE_LIMIT",
          limitReached: true,
          provider: "gemini",
          model: "gemini-3.5-flash-lite",
          error: "Rate limit exceeded (429): quota",
          sessionUsage: {
            totalRequests: 4,
            byModel: [
              {
                provider: "gemini",
                model: "gemini-3.5-flash-lite",
                requests: 3,
                succeeded: 2,
                rateLimited: 1,
                lastStatus: "rate_limited",
                lastLimitReason: "429",
                retryAfterSeconds: 20,
                lastRequestAt: 1,
              },
            ],
            lastRateLimited: null,
          },
        };
      }
      if (mode === "rate-limit-no-usage") {
        return {
          ok: false,
          code: "RATE_LIMIT",
          limitReached: true,
          provider: "gemini",
          model: "gemini-3.5-flash-lite",
          error: "Rate limit exceeded (429)",
        };
      }
      if (mode === "rate-limit-repair") {
        return { ok: true, glsl: brokenGlsl };
      }
      if (mode === "http-error") {
        return { ok: false, code: "HTTP_ERROR", error: "Server error 500" };
      }
      return { ok: true, glsl: validGlsl };
    },
    async requestRepair() {
      return {
        ok: false,
        code: "RATE_LIMIT",
        limitReached: true,
        provider: "gemini",
        model: "gemini-3.5-flash-lite",
        error: "Rate limit exceeded (429): repair quota",
      };
    },
  });

  env.elements.promptEl.value = "Crystal owl";
  await env.elements.promptEl.dispatchEvent("input");

  // Rate limit during generate shows CTA even when configured
  await env.elements.generateBtn.dispatchEvent("click");
  assert.equal(env.elements.setupLlmBtn.hidden, false);
  assert.equal(env.elements.setupLlmBtn.textContent, "Switch Model in LLM Setup");
  assert.match(env.errors.at(-1), /gemini-3\.5-flash-lite/);
  assert.match(env.errors.at(-1), /3 session request/);
  assert.match(env.errors.at(-1), /gemini-3\.8-flash/);

  await env.elements.setupLlmBtn.dispatchEvent("click");
  assert.deepEqual(setupCalls.at(-1), {
    reason: "rate_limit",
    suggestedModel: "gemini-3.8-flash",
  });

  // Switching model clears rate-limit CTA state
  env.setLlmConfig({
    provider: "gemini",
    endpointUrl: "https://generativelanguage.googleapis.com/v1beta",
    model: "gemini-3.8-flash",
    apiKey: "gem-key",
  });
  env.panel.syncUI();
  assert.equal(env.elements.setupLlmBtn.hidden, true);
  assert.equal(env.elements.setupLlmBtn.textContent, "Configure LLM");

  // Missing sessionUsage still produces clear prompt without throwing
  mode = "rate-limit-no-usage";
  env.setLlmConfig({
    provider: "gemini",
    endpointUrl: "https://generativelanguage.googleapis.com/v1beta",
    model: "gemini-3.5-flash-lite",
    apiKey: "gem-key",
  });
  await env.elements.generateBtn.dispatchEvent("click");
  assert.equal(env.elements.setupLlmBtn.hidden, false);
  assert.equal(env.elements.setupLlmBtn.textContent, "Switch Model in LLM Setup");
  assert.match(env.errors.at(-1), /gemini-3\.5-flash-lite/);

  // Rate limit during repair also triggers Switch Model CTA
  mode = "rate-limit-repair";
  await env.elements.generateBtn.dispatchEvent("click");
  assert.equal(env.elements.setupLlmBtn.hidden, false);
  assert.equal(env.elements.setupLlmBtn.textContent, "Switch Model in LLM Setup");

  // Ordinary HTTP_ERROR restores default setupLlmBtn state
  mode = "http-error";
  await env.elements.generateBtn.dispatchEvent("click");
  assert.equal(env.elements.setupLlmBtn.hidden, true);
  assert.equal(env.elements.setupLlmBtn.textContent, "Configure LLM");

  // Successful generation also clears rate-limit CTA
  mode = "rate-limit-gen";
  await env.elements.generateBtn.dispatchEvent("click");
  assert.equal(env.elements.setupLlmBtn.textContent, "Switch Model in LLM Setup");
  mode = "ok";
  await env.elements.generateBtn.dispatchEvent("click");
  assert.equal(env.elements.setupLlmBtn.hidden, true);
  assert.equal(env.elements.setupLlmBtn.textContent, "Configure LLM");
  env.panel.destroy();
});

Deno.test("createCustomShaderPanel deduplicates duplicate and concurrent promotions for the same requestId", async () => {
  const validGlsl =
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(0.1,0.7,0.5,1.0);}";
  let compileCount = 0;
  let saveRecordCount = 0;
  let activateCount = 0;
  let resolveSave = null;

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
  let storedRecord = {
    glsl: "",
    previousGlsl: "",
    prompt: "",
    title: "",
    updatedAt: 0,
    status: "empty",
  };
  let storedGen = {
    status: "idle",
    requestId: "",
    attempt: 0,
    error: "",
    candidateGlsl: "",
    prompt: "",
  };
  const panel = createCustomShaderPanel({
    doc: { activeElement: null },
    elements,
    initialRecord: storedRecord,
    initialGenState: storedGen,
    initialLlmConfig: { provider: "openai", apiKey: "sk-test" },
    compileShader() {
      compileCount++;
      return { ok: true, error: null };
    },
    getCompiledShader: () => validGlsl,
    loadLlmConfig: async () => ({ provider: "openai", apiKey: "sk-test" }),
    requestGenerate: async ({ requestId }) => {
      // Simulate storage.onChanged promoting the same requestId before requestGenerate resolves
      await panel.compileAndPromoteCandidate(validGlsl, "Neon fox", requestId, 0);
      return { ok: true, glsl: validGlsl, requestId };
    },
    requestRepair: async () => ({ ok: false, error: "unexpected repair" }),
    requestCancel: async () => ({ ok: true }),
    saveRecord: (rec) => {
      saveRecordCount++;
      if (resolveSave === "defer") {
        return new Promise((resolve) => {
          resolveSave = () => {
            storedRecord = { ...rec };
            resolve(storedRecord);
          };
        });
      }
      storedRecord = { ...rec };
      return Promise.resolve(storedRecord);
    },
    saveGenState: async (st) => {
      storedGen = { ...st };
      return storedGen;
    },
    onShaderActivated: async () => {
      activateCount++;
    },
    showError: () => {},
  });

  // 1. Sequential duplicate call with same requestId promotes only once
  const first = await panel.compileAndPromoteCandidate(validGlsl, "Fox", "req-dup-1");
  const second = await panel.compileAndPromoteCandidate(validGlsl, "Fox", "req-dup-1");
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(compileCount, 1);
  assert.equal(saveRecordCount, 1);
  assert.equal(activateCount, 1);

  // 2. Overlapping concurrent calls while saveRecord is pending are safely ignored
  compileCount = 0;
  saveRecordCount = 0;
  activateCount = 0;
  resolveSave = "defer";
  const p1 = panel.compileAndPromoteCandidate(validGlsl, "Fox", "req-conc-1");
  const p2 = panel.compileAndPromoteCandidate(validGlsl, "Fox", "req-conc-1");
  assert.equal((await p2).ok, true);
  assert.equal(compileCount, 1);
  assert.equal(saveRecordCount, 1);
  assert.equal(activateCount, 0);
  resolveSave();
  assert.equal((await p1).ok, true);
  assert.equal(compileCount, 1);
  assert.equal(saveRecordCount, 1);
  assert.equal(activateCount, 1);

  // 3. generateBtn skips duplicate promotion when storage listener already promoted requestId
  compileCount = 0;
  saveRecordCount = 0;
  activateCount = 0;
  resolveSave = null;
  elements.promptEl.value = "Neon fox";
  await elements.promptEl.dispatchEvent("input");
  await elements.generateBtn.dispatchEvent("click");
  assert.equal(compileCount, 1);
  assert.equal(saveRecordCount, 1);
  assert.equal(activateCount, 1);

  panel.destroy();
});

Deno.test("createCustomShaderPanel ignores superseded in-flight repairs, saves, and failing compiles", async () => {
  const brokenGlsl =
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=badVar;}";
  const glsl1 =
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(1.0,0.0,0.0,1.0);}";
  const glsl2 =
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(0.0,1.0,0.0,1.0);}";

  let resolveRepair = null;
  const compileCalls = [];
  const errors = [];
  const activations = [];
  let activeGlsl = glsl1;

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
  let storedRecord = {
    glsl: glsl1,
    previousGlsl: "",
    prompt: "Old",
    title: "Old",
    updatedAt: 1,
    status: "ready",
  };
  let storedGen = {
    status: "idle",
    requestId: "",
    attempt: 0,
    error: "",
    candidateGlsl: "",
    prompt: "",
  };

  const panel = createCustomShaderPanel({
    doc: { activeElement: null },
    elements,
    initialRecord: storedRecord,
    initialGenState: storedGen,
    initialLlmConfig: { provider: "openai", apiKey: "sk-test" },
    compileShader(src) {
      compileCalls.push(src);
      if (src.includes("badVar")) return { ok: false, error: "badVar undeclared" };
      activeGlsl = src;
      return { ok: true, error: null };
    },
    getCompiledShader: () => activeGlsl,
    loadLlmConfig: async () => ({ provider: "openai", apiKey: "sk-test" }),
    requestGenerate: async () => ({ ok: true, glsl: brokenGlsl }),
    requestRepair: () =>
      new Promise((resolve) => {
        resolveRepair = resolve;
      }),
    requestCancel: async () => ({ ok: true }),
    saveRecord: async (rec) => {
      storedRecord = { ...rec };
      return storedRecord;
    },
    saveGenState: async (st) => {
      storedGen = { ...st };
      return storedGen;
    },
    onShaderActivated: async (payload) => {
      activations.push(payload);
    },
    showError: (msg) => errors.push(msg),
  });

  // Start req-1 which enters deferred repair
  const req1Promise = panel.compileAndPromoteCandidate(brokenGlsl, "Old", "req-1", 0);
  await Promise.resolve();

  // Start newer req-2 and reject a direct superseded failing compile for req-1
  panel.setGenState({
    status: "generating",
    requestId: "req-2",
    attempt: 1,
    error: "",
    candidateGlsl: "",
    prompt: "Owl",
  });
  const compilesBeforeSuperseded = compileCalls.length;
  const errorsBeforeSuperseded = errors.length;
  const staleFail = await panel.compileAndPromoteCandidate(brokenGlsl, "Old", "req-1-old", 0);
  assert.equal(staleFail.ok, false);
  assert.equal(compileCalls.length, compilesBeforeSuperseded);
  assert.equal(errors.length, errorsBeforeSuperseded);

  // Promote req-2 successfully
  const req2Res = await panel.compileAndPromoteCandidate(glsl2, "Owl", "req-2", 0);
  assert.equal(req2Res.ok, true);
  assert.equal(storedRecord.glsl, glsl2);
  assert.equal(activations.length, 1);
  assert.equal(activations[0].glsl, glsl2);

  // Resolve deferred req-1 repair with a failure -> must not roll back or write error over req-2
  const compilesBeforeLateRepair = compileCalls.length;
  const errorsBeforeLateRepair = errors.length;
  resolveRepair({ ok: false, error: "late repair failed" });
  const req1Res = await req1Promise;
  assert.equal(req1Res.ok, false);
  assert.equal(compileCalls.length, compilesBeforeLateRepair);
  assert.equal(errors.length, errorsBeforeLateRepair);
  assert.equal(storedRecord.glsl, glsl2);
  assert.equal(activeGlsl, glsl2);
  assert.equal(activations.length, 1);

  panel.destroy();
});

Deno.test("createCustomShaderPanel resetGlslBtn clears metadata and invokes onShaderActivated while preserving previousGlsl", async () => {
  const workingGlsl =
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(0.3,0.4,0.8,1.0);}";
  const env = createPanelEnv({
    initialRecord: {
      glsl: workingGlsl,
      previousGlsl: "",
      prompt: "Neon fox",
      title: "Neon fox",
      updatedAt: 42,
      status: "ready",
    },
  });

  await env.elements.resetGlslBtn.dispatchEvent("click");

  assert.equal(env.getStoredRecord().glsl, "");
  assert.equal(env.getStoredRecord().previousGlsl, workingGlsl);
  assert.equal(env.getStoredRecord().prompt, "");
  assert.equal(env.getStoredRecord().title, "");
  assert.equal(env.getStoredRecord().status, "empty");
  assert.equal(env.activated.length, 1);
  assert.equal(env.activated[0].prompt, "");
  assert.equal(env.activated[0].title, "");
  assert.equal(env.activated[0].glsl, "");
  assert.ok(env.activated[0].updatedAt > 0);
  assert.equal(env.elements.glslEditorEl.value, DEFAULT_CUSTOM_FRAGMENT_SHADER);

  env.panel.destroy();
});

Deno.test("createDirectLlmRunner forwards onStageChange across generate, INVALID_GLSL retry, and repair", async () => {
  const validGlsl =
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(1.0);}";
  const brief = "Geometric cyan fox emblem with smooth breathing rim glow.";
  const callStages = [];
  const ctorStages = [];
  let genCalls = 0;

  const runner = createDirectLlmRunner({
    getConfig: () => ({ provider: "openai", apiKey: "sk-test" }),
    onStageChange: (stage) => ctorStages.push(stage),
    async generateShaderFn(params) {
      genCalls++;
      if (genCalls === 1) {
        params.onStageChange?.("refining");
        params.onStageChange?.("sleeping");
        params.onStageChange?.("generating");
        return {
          ok: false,
          code: "INVALID_GLSL",
          error: "Missing fragColor",
          rawGlsl: "#version 300 es\nvoid main(){}",
          refinedPrompt: brief,
        };
      }
      params.onStageChange?.("sleeping");
      params.onStageChange?.("repairing");
      return { ok: true, glsl: validGlsl, rawText: validGlsl, refinedPrompt: params.refinedPrompt };
    },
  });

  const genRes = await runner.generate({
    prompt: "Neon fox",
    onStageChange: (stage) => callStages.push(stage),
  });
  assert.equal(genRes.ok, true);
  assert.deepEqual(callStages, ["refining", "sleeping", "generating", "sleeping", "repairing"]);
  assert.deepEqual(ctorStages, []);

  // Call-level onStageChange on repair()
  const repairStages = [];
  await runner.repair({
    prompt: "Neon fox",
    brokenGlsl: "#version 300 es\nvoid main(){}",
    compilerError: "syntax error",
    attempt: 1,
    refinedPrompt: brief,
    onStageChange: (stage) => repairStages.push(stage),
  });
  assert.deepEqual(repairStages, ["sleeping", "repairing"]);
  assert.deepEqual(ctorStages, []);

  // Constructor-level fallback for both generate retry and repair
  let fallbackCalls = 0;
  const fallbackRunner = createDirectLlmRunner({
    getConfig: () => ({ provider: "openai", apiKey: "sk-test" }),
    onStageChange: (stage) => ctorStages.push(stage),
    async generateShaderFn(params) {
      fallbackCalls++;
      if (fallbackCalls === 1) {
        params.onStageChange?.("refining");
        return {
          ok: false,
          code: "INVALID_GLSL",
          error: "bad",
          rawGlsl: "void main(){}",
          refinedPrompt: brief,
        };
      }
      params.onStageChange?.("sleeping");
      params.onStageChange?.("repairing");
      return { ok: true, glsl: validGlsl, rawText: validGlsl, refinedPrompt: params.refinedPrompt };
    },
  });
  await fallbackRunner.generate({ prompt: "Neon fox" });
  await fallbackRunner.repair({
    prompt: "Neon fox",
    brokenGlsl: "void main(){}",
    compilerError: "bad",
    attempt: 1,
    refinedPrompt: brief,
  });
  assert.deepEqual(ctorStages, ["refining", "sleeping", "repairing", "sleeping", "repairing"]);
});

Deno.test("createCustomShaderPanel treats sleeping as busy, guards double-click, cancels, protects repair child IDs, and handles reopen mid-sleep", async () => {
  const brokenGlsl =
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=badVar;}";
  const fixedGlsl =
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(0.4,0.8,0.9,1.0);}";

  // 1. UI state, double-click guard, and cancel while sleeping
  {
    let generateCalls = 0;
    let cancelCalls = 0;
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
        status: "sleeping",
        requestId: "req-sleep-1",
        attempt: 1,
        error: "",
        candidateGlsl: "",
        prompt: "Fox",
      },
      async requestGenerate() {
        generateCalls++;
        return { ok: true, glsl: fixedGlsl };
      },
      async requestCancel() {
        cancelCalls++;
        return { ok: true };
      },
    });

    assert.equal(env.elements.generateBtn.disabled, true);
    assert.equal(env.elements.generateBtn.textContent, "Sleeping...");
    assert.equal(env.elements.genStatusEl.textContent, "Sleeping...");
    assert.equal(env.elements.cancelBtn.hidden, false);
    assert.equal(env.elements.revertBtn.hidden, true);

    env.elements.promptEl.value = "Neon fox";
    await env.elements.promptEl.dispatchEvent("input");
    await env.elements.generateBtn.dispatchEvent("click");
    assert.equal(generateCalls, 0);

    await env.elements.cancelBtn.dispatchEvent("click");
    assert.equal(cancelCalls, 1);
    assert.equal(env.getStoredGen().status, "idle");
    assert.equal(env.elements.generateBtn.disabled, false);
    assert.equal(env.elements.cancelBtn.hidden, true);
    env.panel.destroy();
  }

  // 2. Repair child requestId (<req>-r1) updates UI without superseding parent compileAndPromoteCandidate
  {
    let resolveRepair = null;
    const env = createPanelEnv({
      compileShader(src) {
        if (src.includes("badVar")) return { ok: false, error: "undeclared badVar" };
        return { ok: true, error: null };
      },
      requestRepair({ requestId }) {
        assert.equal(requestId, "req-1-r1");
        return new Promise((resolve) => {
          resolveRepair = resolve;
        });
      },
    });

    const promotePromise = env.panel.compileAndPromoteCandidate(brokenGlsl, "Fox", "req-1", 0);
    await Promise.resolve();

    env.panel.setGenState({
      status: "sleeping",
      requestId: "req-1-r1",
      attempt: 1,
      error: "",
      candidateGlsl: "",
      prompt: "Fox",
    });
    env.panel.syncUI();
    assert.equal(env.elements.genStatusEl.textContent, "Sleeping...");
    assert.equal(env.elements.generateBtn.textContent, "Sleeping...");

    env.panel.setGenState({
      status: "repairing",
      requestId: "req-1-r1",
      attempt: 1,
      error: "",
      candidateGlsl: "",
      prompt: "Fox",
    });
    env.panel.syncUI();
    assert.equal(env.elements.genStatusEl.textContent, "Repairing GLSL compile errors...");

    resolveRepair({ ok: true, glsl: fixedGlsl });
    const res = await promotePromise;
    assert.equal(res.ok, true);
    assert.equal(env.getStoredRecord().glsl, fixedGlsl);
    env.panel.destroy();
  }

  // 3. Popup reopen mid-sleep tracks activeRequestId from both initialGenState and setGenState
  {
    const reopenInit = createPanelEnv({
      initialGenState: {
        status: "sleeping",
        requestId: "req-bg-1",
        attempt: 1,
        error: "",
        candidateGlsl: "",
        prompt: "Fox",
      },
    });
    const staleRes = await reopenInit.panel.compileAndPromoteCandidate(
      fixedGlsl,
      "Old",
      "req-other",
      0,
    );
    assert.equal(staleRes.ok, false);
    const okRes = await reopenInit.panel.compileAndPromoteCandidate(
      fixedGlsl,
      "Fox",
      "req-bg-1",
      0,
    );
    assert.equal(okRes.ok, true);
    assert.equal(reopenInit.getStoredRecord().glsl, fixedGlsl);
    reopenInit.panel.destroy();

    const reopenUpdate = createPanelEnv();
    reopenUpdate.panel.setGenState({
      status: "sleeping",
      requestId: "req-bg-2",
      attempt: 1,
      error: "",
      candidateGlsl: "",
      prompt: "Fox",
    });
    const staleRes2 = await reopenUpdate.panel.compileAndPromoteCandidate(
      fixedGlsl,
      "Old",
      "req-other",
      0,
    );
    assert.equal(staleRes2.ok, false);
    const okRes2 = await reopenUpdate.panel.compileAndPromoteCandidate(
      fixedGlsl,
      "Fox",
      "req-bg-2",
      0,
    );
    assert.equal(okRes2.ok, true);
    assert.equal(reopenUpdate.getStoredRecord().glsl, fixedGlsl);
    reopenUpdate.panel.destroy();
  }
});

Deno.test("createDirectLlmRunner forwards promptMode on generate, auto-repair retries, and explicit repair", async () => {
  const validGlsl =
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(1.0);}";
  const calls = [];
  const runner = createDirectLlmRunner({
    getConfig: () => ({ provider: "openai", apiKey: "sk-test" }),
    async generateShaderFn(params) {
      calls.push(params);
      if (params.repairContext) {
        return { ok: true, glsl: validGlsl, rawText: validGlsl };
      }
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
  });

  // Explicit "character" with INVALID_GLSL retry forwards "character" to both calls
  const resCharacter = await runner.generate({ prompt: "Fox", promptMode: "character" });
  assert.equal(resCharacter.ok, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].promptMode, "character");
  assert.equal(calls[1].promptMode, "character");
  assert.equal(calls[1].repairContext.attempt, 1);

  // Explicit "scene" with INVALID_GLSL retry forwards "scene" to both calls
  calls.length = 0;
  const resScene = await runner.generate({ prompt: "Synthwave canyon", promptMode: "scene" });
  assert.equal(resScene.ok, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].promptMode, "scene");
  assert.equal(calls[1].promptMode, "scene");
  assert.equal(calls[1].repairContext.attempt, 1);

  // Omitted or legacy promptMode defaults to "character"
  calls.length = 0;
  await runner.generate({ prompt: "Fox" });
  assert.equal(calls[0].promptMode, "character");
  assert.equal(calls[1].promptMode, "character");

  // Explicit repair() forwards requested promptMode and defaults omitted/legacy/invalid to "character"
  for (
    const [mode, expected] of [
      ["scene", "scene"],
      ["character", "character"],
      [undefined, "character"],
      ["basic", "character"],
      ["detailed", "character"],
      ["bogus", "character"],
    ]
  ) {
    calls.length = 0;
    await runner.repair({
      prompt: "Fox",
      brokenGlsl: "void main(){}",
      compilerError: "syntax error",
      attempt: 1,
      ...(mode === undefined ? {} : { promptMode: /** @type {any} */ (mode) }),
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].promptMode, expected);
  }
});

Deno.test("createCustomShaderPanel manages promptModeEl binding, busy locking, forwarding, and sanitization", async () => {
  const generateCalls = [];
  const repairCalls = [];
  const modeChanges = [];
  let failNextCompile = false;
  const env = createPanelEnv({
    initialPromptMode: "scene",
    onPromptModeChange: (mode) => modeChanges.push(mode),
    compileShader: () => {
      if (failNextCompile) {
        failNextCompile = false;
        return { ok: false, error: "syntax error" };
      }
      return { ok: true, error: null };
    },
    requestGenerate: async (params) => {
      generateCalls.push(params);
      return { ok: true, glsl: DEFAULT_CUSTOM_FRAGMENT_SHADER };
    },
    requestRepair: async (params) => {
      repairCalls.push(params);
      return { ok: true, glsl: DEFAULT_CUSTOM_FRAGMENT_SHADER };
    },
  });

  assert.equal(env.elements.promptModeEl.value, "scene");
  assert.equal(env.panel.getPromptMode(), "scene");

  // Change event updates getPromptMode() and notifies onPromptModeChange
  env.elements.promptModeEl.value = "character";
  await env.elements.promptModeEl.dispatchEvent("change");
  assert.equal(env.panel.getPromptMode(), "character");
  assert.deepEqual(modeChanges, ["character"]);

  // Legacy and invalid DOM values sanitize to "character"
  for (const badVal of ["basic", "detailed", "verbose"]) {
    env.elements.promptModeEl.value = badVal;
    await env.elements.promptModeEl.dispatchEvent("change");
    assert.equal(env.panel.getPromptMode(), "character");
    assert.equal(env.elements.promptModeEl.value, "character");
  }

  // setPromptMode updates DOM and sanitizes legacy/bogus values
  env.panel.setPromptMode("scene");
  assert.equal(env.panel.getPromptMode(), "scene");
  assert.equal(env.elements.promptModeEl.value, "scene");
  for (const badVal of ["basic", "detailed", "bogus"]) {
    env.panel.setPromptMode(/** @type {any} */ (badVal));
    assert.equal(env.panel.getPromptMode(), "character");
    assert.equal(env.elements.promptModeEl.value, "character");
  }

  // Generate click forwards currently selected promptMode to both generate and compile-repair
  failNextCompile = true;
  env.panel.setPromptMode("scene");
  env.elements.promptEl.value = "Synthwave canyon";
  await env.elements.promptEl.dispatchEvent("input");
  await env.elements.generateBtn.dispatchEvent("click");
  assert.equal(generateCalls.length, 1);
  assert.equal(generateCalls[0].promptMode, "scene");
  assert.equal(repairCalls.length, 1);
  assert.equal(repairCalls[0].promptMode, "scene");

  // Busy states disable promptModeEl; idle/error/cancel re-enable it
  for (const busyStatus of ["refining", "sleeping", "generating", "repairing"]) {
    env.panel.setGenState({
      status: busyStatus,
      requestId: "req-busy",
      attempt: 1,
      error: "",
      candidateGlsl: "",
      prompt: "Cyber owl",
    });
    env.panel.syncUI();
    assert.equal(
      env.elements.promptModeEl.disabled,
      true,
      `Expected promptModeEl disabled during ${busyStatus}`,
    );
  }
  for (const freeStatus of ["idle", "error"]) {
    env.panel.setGenState({
      status: freeStatus,
      requestId: "",
      attempt: 0,
      error: freeStatus === "error" ? "boom" : "",
      candidateGlsl: "",
      prompt: "Cyber owl",
    });
    env.panel.syncUI();
    assert.equal(
      env.elements.promptModeEl.disabled,
      false,
      `Expected promptModeEl enabled during ${freeStatus}`,
    );
  }
  env.panel.setGenState({
    status: "generating",
    requestId: "req-cancel",
    attempt: 1,
    error: "",
    candidateGlsl: "",
    prompt: "Cyber owl",
  });
  env.panel.syncUI();
  assert.equal(env.elements.promptModeEl.disabled, true);
  await env.elements.cancelBtn.dispatchEvent("click");
  assert.equal(env.elements.promptModeEl.disabled, false);
  env.panel.destroy();

  // Default initialPromptMode and missing promptModeEl work without throwing
  const defaultEnv = createPanelEnv({ omitPromptModeEl: true });
  assert.equal(defaultEnv.panel.getPromptMode(), "character");
  defaultEnv.panel.setPromptMode("scene");
  assert.equal(defaultEnv.panel.getPromptMode(), "scene");
  defaultEnv.panel.syncUI();
  defaultEnv.panel.destroy();
});

Deno.test("createCustomShaderPanel defaults to starter fox mask shader and idle copy when configured with empty record", () => {
  const env = createPanelEnv();
  assert.equal(env.elements.glslEditorEl.value, DEFAULT_CUSTOM_FRAGMENT_SHADER);
  assert.match(env.elements.genStatusEl.textContent, /starter fox mask shader/i);
  assert.doesNotMatch(env.elements.genStatusEl.textContent, /crystal/i);
  env.panel.destroy();
});

Deno.test("createCustomShaderPanel syncs promptMode when clicking starter chips and guards busy/invalid cases", async () => {
  const modeChanges = [];
  const env = createPanelEnv({
    initialPromptMode: "character",
    onPromptModeChange: (mode) => modeChanges.push(mode),
  });

  const scenePrompt =
    "Synthwave desert canyon highway racing toward a glowing sliced sunset with neon grid floor and mountain peaks pulsing to voice";
  const charPrompt =
    "Geometric cybernetic neon fox mask floating in dark space, glowing cyan whiskers pulsing to voice";
  const otherCharPrompt =
    "Minimalist holographic golden owl emblem with concentric audio spectrum rings and subtle scanlines";

  // Clicking a scene chip switches mode, syncs promptModeEl, and notifies once
  await env.elements.presetsEl.dispatchEvent("click", {
    target: {
      dataset: { prompt: scenePrompt, promptMode: "scene" },
      getAttribute: (name) =>
        name === "data-prompt" ? scenePrompt : name === "data-prompt-mode" ? "scene" : null,
    },
  });
  assert.equal(env.elements.promptEl.value, scenePrompt);
  assert.equal(env.elements.promptCountEl.textContent, `${scenePrompt.length}/500`);
  assert.equal(env.panel.getPromptMode(), "scene");
  assert.equal(env.elements.promptModeEl.value, "scene");
  assert.deepEqual(modeChanges, ["scene"]);

  // Clicking a character chip switches back to character and notifies once
  await env.elements.presetsEl.dispatchEvent("click", {
    target: {
      dataset: { prompt: charPrompt, promptMode: "character" },
      getAttribute: (name) =>
        name === "data-prompt" ? charPrompt : name === "data-prompt-mode" ? "character" : null,
    },
  });
  assert.equal(env.elements.promptEl.value, charPrompt);
  assert.equal(env.panel.getPromptMode(), "character");
  assert.equal(env.elements.promptModeEl.value, "character");
  assert.deepEqual(modeChanges, ["scene", "character"]);

  // Clicking another chip with the same mode fills prompt without redundant callback
  await env.elements.presetsEl.dispatchEvent("click", {
    target: {
      dataset: { prompt: otherCharPrompt, promptMode: "character" },
    },
  });
  assert.equal(env.elements.promptEl.value, otherCharPrompt);
  assert.equal(env.elements.promptCountEl.textContent, `${otherCharPrompt.length}/500`);
  assert.equal(env.panel.getPromptMode(), "character");
  assert.deepEqual(modeChanges, ["scene", "character"]);

  // Clicking a nested child element resolves chip via closest("[data-prompt]")
  const chipEl = {
    getAttribute: (name) =>
      name === "data-prompt" ? scenePrompt : name === "data-prompt-mode" ? "scene" : null,
  };
  await env.elements.presetsEl.dispatchEvent("click", {
    target: {
      closest: (selector) => (selector === "[data-prompt]" ? chipEl : null),
    },
  });
  assert.equal(env.elements.promptEl.value, scenePrompt);
  assert.equal(env.panel.getPromptMode(), "scene");
  assert.equal(env.elements.promptModeEl.value, "scene");
  assert.deepEqual(modeChanges, ["scene", "character", "scene"]);

  // Missing, legacy, invalid, and careless-mock data-prompt-mode values leave mode unchanged
  modeChanges.length = 0;
  for (
    const target of [
      { dataset: { prompt: charPrompt } },
      { dataset: { prompt: charPrompt, promptMode: "basic" } },
      { dataset: { prompt: charPrompt, promptMode: "detailed" } },
      { dataset: { prompt: charPrompt, promptMode: "invalid" } },
      { dataset: { prompt: "Neon glowing fox" }, getAttribute: () => "Neon glowing fox" },
    ]
  ) {
    await env.elements.presetsEl.dispatchEvent("click", { target });
    assert.equal(env.panel.getPromptMode(), "scene");
    assert.equal(env.elements.promptModeEl.value, "scene");
  }
  assert.deepEqual(modeChanges, []);

  // Busy states lock promptMode against starter chip clicks
  for (const busyStatus of ["refining", "sleeping", "generating", "repairing"]) {
    env.panel.setGenState({
      status: busyStatus,
      requestId: `req-${busyStatus}`,
      attempt: 1,
      error: "",
      candidateGlsl: "",
      prompt: scenePrompt,
    });
    await env.elements.presetsEl.dispatchEvent("click", {
      target: {
        dataset: { prompt: charPrompt, promptMode: "character" },
      },
    });
    assert.equal(
      env.panel.getPromptMode(),
      "scene",
      `Expected promptMode locked during ${busyStatus}`,
    );
    assert.equal(
      env.elements.promptModeEl.value,
      "scene",
      `Expected promptModeEl value locked during ${busyStatus}`,
    );
  }
  assert.deepEqual(modeChanges, []);
  env.panel.destroy();

  // Works without throwing when promptModeEl is omitted
  const omittedModeChanges = [];
  const omittedEnv = createPanelEnv({
    omitPromptModeEl: true,
    initialPromptMode: "character",
    onPromptModeChange: (mode) => omittedModeChanges.push(mode),
  });
  await omittedEnv.elements.presetsEl.dispatchEvent("click", {
    target: {
      dataset: { prompt: scenePrompt, promptMode: "scene" },
    },
  });
  assert.equal(omittedEnv.panel.getPromptMode(), "scene");
  assert.deepEqual(omittedModeChanges, ["scene"]);
  omittedEnv.panel.destroy();
});
