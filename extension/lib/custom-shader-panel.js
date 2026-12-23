import { DEFAULT_CUSTOM_FRAGMENT_SHADER } from "./shaders/avatar-shaders.js";
import { MAX_CUSTOM_PROMPT_LENGTH } from "./shaders/custom-shader-validator.js";
import {
  generateShader,
  LLM_PROVIDERS,
  sanitizeLlmConfig,
  testLlmConnection,
} from "./llm/shader-llm-client.js";

/**
 * Stored custom shader record managed by {@link createCustomShaderPanel}.
 * @typedef {Object} CustomShaderRecordState
 * @property {string} glsl
 * @property {string} previousGlsl
 * @property {string} prompt
 * @property {string} title
 * @property {number} updatedAt
 * @property {string} status
 */

/**
 * In-flight or settled custom shader generation state snapshot.
 * @typedef {Object} CustomGenStateSnapshot
 * @property {string} status
 * @property {string} requestId
 * @property {number} attempt
 * @property {string} error
 * @property {string} candidateGlsl
 * @property {string} prompt
 * @property {number} [updatedAt]
 */

/**
 * DOM element bindings accepted by {@link createCustomShaderPanel}.
 * @typedef {Object} CustomShaderPanelElements
 * @property {HTMLTextAreaElement | null} [promptEl]
 * @property {HTMLElement | null} [promptCountEl]
 * @property {HTMLElement | null} [presetsEl]
 * @property {HTMLButtonElement | null} [generateBtn]
 * @property {HTMLButtonElement | null} [cancelBtn]
 * @property {HTMLButtonElement | null} [revertBtn]
 * @property {HTMLElement | null} [genStatusEl]
 * @property {HTMLButtonElement | null} [setupLlmBtn]
 * @property {HTMLTextAreaElement | null} [glslEditorEl]
 * @property {HTMLButtonElement | null} [applyGlslBtn]
 * @property {HTMLButtonElement | null} [resetGlslBtn]
 */

/**
 * Dependency-injected options for {@link createCustomShaderPanel}.
 * @typedef {Object} CustomShaderPanelOptions
 * @property {Document | null} [doc]
 * @property {CustomShaderPanelElements} [elements]
 * @property {(glslSource: string) => { ok: boolean, error: string | null }} compileShader
 * @property {() => string} getCompiledShader
 * @property {() => string} [getTitleFallback]
 * @property {() => Promise<any>} loadLlmConfig
 * @property {(params: { requestId: string, prompt: string }) => Promise<any>} requestGenerate
 * @property {(params: { requestId: string, prompt: string, brokenGlsl: string, compilerError: string, attempt: number, refinedPrompt?: string }) => Promise<any>} requestRepair
 * @property {() => Promise<any>} requestCancel
 * @property {(record: CustomShaderRecordState) => Promise<CustomShaderRecordState>} saveRecord
 * @property {(state: CustomGenStateSnapshot) => Promise<CustomGenStateSnapshot>} saveGenState
 * @property {(payload: { prompt: string, title: string, updatedAt: number, glsl: string, revertOnly?: boolean }) => Promise<any>} onShaderActivated
 * @property {() => void} [onSetupLlm]
 * @property {(msg: string) => void} showError
 * @property {() => void} [onAfterSync]
 * @property {string} [configuredIdleText]
 * @property {string} [unconfiguredIdleText]
 * @property {string} [unconfiguredErrorText]
 * @property {string} [unavailableWorkerText]
 * @property {Partial<CustomShaderRecordState>} [initialRecord]
 * @property {Partial<CustomGenStateSnapshot>} [initialGenState]
 * @property {any} [initialLlmConfig]
 */

/**
 * Controller handle returned by {@link createCustomShaderPanel}.
 * @typedef {Object} CustomShaderPanelHandle
 * @property {() => CustomShaderRecordState} getRecord
 * @property {(next: Partial<CustomShaderRecordState> | null | undefined) => void} setRecord
 * @property {() => CustomGenStateSnapshot} getGenState
 * @property {(next: Partial<CustomGenStateSnapshot> | null | undefined) => void} setGenState
 * @property {() => any} getLlmConfig
 * @property {(next: any) => void} setLlmConfig
 * @property {() => string} getPromptDraft
 * @property {(next: string) => void} setPromptDraft
 * @property {() => string} getPromotedRequestId
 * @property {() => void} syncUI
 * @property {(candidateGlsl: string, promptText: string, requestId: string, attempt?: number, refinedPrompt?: string) => Promise<{ ok: boolean, error?: string }>} compileAndPromoteCandidate
 * @property {() => void} destroy
 */

/**
 * Options for {@link bindLlmConfigForm}.
 * @typedef {Object} LlmConfigFormOptions
 * @property {HTMLSelectElement | null} [providerEl]
 * @property {HTMLInputElement | null} [endpointEl]
 * @property {HTMLInputElement | null} [modelEl]
 * @property {HTMLInputElement | null} [apiKeyEl]
 * @property {HTMLElement | null} [guideEl]
 * @property {HTMLButtonElement | null} [testBtn]
 * @property {HTMLButtonElement | null} [clearKeyBtn]
 * @property {HTMLElement | null} [statusEl]
 * @property {((config: import("./llm/shader-llm-client.js").SanitizedLlmConfig) => void) | null} [onChange]
 * @property {(msg: string) => void} [onError]
 * @property {(config: import("./llm/shader-llm-client.js").SanitizedLlmConfig) => Promise<any>} [testConnectionFn]
 * @property {() => Promise<any> | any} [onClearKey]
 * @property {string} [clearStatusText]
 * @property {boolean} [clearOnDestroy]
 * @property {any} [initialConfig]
 */

/**
 * Handle returned by {@link bindLlmConfigForm}.
 * @typedef {Object} LlmConfigFormHandle
 * @property {(providerId: string) => void} syncPlaceholders
 * @property {() => import("./llm/shader-llm-client.js").SanitizedLlmConfig} readConfig
 * @property {(cfg: any) => void} syncForm
 * @property {() => void} clearApiKey
 * @property {() => void} destroy
 */

/**
 * Options for {@link createDirectLlmRunner}.
 * @typedef {Object} DirectLlmRunnerOptions
 * @property {() => any} getConfig
 * @property {typeof generateShader} [generateShaderFn]
 * @property {typeof testLlmConnection} [testConnectionFn]
 * @property {((stage: "refining" | "generating") => void) | null} [onStageChange]
 */

/**
 * In-page LLM execution handle returned by {@link createDirectLlmRunner}.
 * @typedef {Object} DirectLlmRunner
 * @property {(params: { prompt: string, onStageChange?: ((stage: "refining" | "generating") => void) | null }) => Promise<any>} generate
 * @property {(params: { prompt: string, brokenGlsl: string, compilerError: string, attempt: number, refinedPrompt?: string }) => Promise<any>} repair
 * @property {(configOverride?: any) => Promise<any>} testConnection
 * @property {() => void} cancel
 * @property {() => void} destroy
 */

const EMPTY_RECORD = Object.freeze({
  glsl: "",
  previousGlsl: "",
  prompt: "",
  title: "",
  updatedAt: 0,
  status: "empty",
});

const EMPTY_GEN_STATE = Object.freeze({
  status: "idle",
  requestId: "",
  attempt: 0,
  error: "",
  candidateGlsl: "",
  prompt: "",
  updatedAt: 0,
});

function formatNetworkError(errRes, config) {
  if (!errRes || errRes.ok || errRes.code !== "NETWORK") return errRes;
  const base = String(errRes.error || "Network request failed.");
  const hint = config?.provider === "custom"
    ? " Check browser CORS headers (for local Ollama, set OLLAMA_ORIGINS) and that HTTPS pages can reach your endpoint."
    : " Check your network connection and browser CORS permissions for this endpoint.";
  return { ...errRes, error: `${base}${hint}` };
}

/**
 * Derives a compact display title from a custom avatar prompt description.
 *
 * @param {string} promptText
 * @returns {string}
 */
export function deriveTitleFromPrompt(promptText) {
  const clean = typeof promptText === "string" ? promptText.trim().replace(/\s+/g, " ") : "";
  if (!clean) return "Custom Avatar";
  return clean.length > 48 ? `${clean.slice(0, 45)}...` : clean;
}

/**
 * Returns whether an LLM configuration contains enough credentials or endpoint
 * settings to attempt custom shader generation.
 *
 * @param {any} cfg
 * @returns {boolean}
 */
export function isLlmConfigured(cfg) {
  if (!cfg || typeof cfg !== "object") return false;
  if (cfg.provider === "custom") {
    return Boolean(cfg.endpointUrl || cfg.model || cfg.apiKey);
  }
  return Boolean(typeof cfg.apiKey === "string" && cfg.apiKey.trim());
}

/**
 * Binds provider/endpoint/model/API-key form controls with default switching,
 * placeholders, optional connection testing, and key clearing.
 *
 * @param {LlmConfigFormOptions} [options={}]
 * @returns {LlmConfigFormHandle}
 */
export function bindLlmConfigForm(options = {}) {
  const {
    providerEl = null,
    endpointEl = null,
    modelEl = null,
    apiKeyEl = null,
    guideEl = null,
    testBtn = null,
    clearKeyBtn = null,
    statusEl = null,
    onChange = null,
    onError = null,
    testConnectionFn = null,
    onClearKey = null,
    clearStatusText = "Cleared API key from session memory.",
    clearOnDestroy = false,
    initialConfig = null,
  } = options;

  let prevProviderId = "gemini";
  let testing = false;
  let destroyed = false;
  /** @type {Array<() => void>} */
  const cleanups = [];

  function listen(el, type, fn) {
    if (!el || typeof el.addEventListener !== "function") return;
    el.addEventListener(type, fn);
    cleanups.push(() => el.removeEventListener?.(type, fn));
  }

  function formatApiKeyPlaceholder(meta) {
    if (!meta.requiresApiKey) return "Optional for local Ollama";
    const shortLabel = meta.label.replace(/\s*\([^)]*\)\s*/g, "").replace(/\s+API$/i, "").trim();
    return `Enter ${shortLabel} API key`;
  }

  function renderGuide(providerId) {
    if (!guideEl || typeof guideEl.appendChild !== "function") return;
    const doc = guideEl.ownerDocument ?? (typeof document !== "undefined" ? document : null);
    if (!doc || typeof doc.createElement !== "function") return;

    const meta = LLM_PROVIDERS[providerId] ?? LLM_PROVIDERS.gemini;
    if (typeof guideEl.replaceChildren === "function") {
      guideEl.replaceChildren();
    } else {
      guideEl.textContent = "";
    }

    if (Array.isArray(meta.setupSteps) && meta.setupSteps.length > 0) {
      const list = doc.createElement("ol");
      list.className = "llm-guide-steps";
      for (const stepText of meta.setupSteps) {
        const li = doc.createElement("li");
        li.textContent = stepText;
        list.appendChild(li);
      }
      guideEl.appendChild(list);
    }

    if (meta.keyUrl || meta.hintUrl) {
      const linksRow = doc.createElement("p");
      linksRow.className = "llm-guide-links";
      if (meta.keyUrl) {
        const keyLink = doc.createElement("a");
        keyLink.className = "llm-guide-link";
        keyLink.setAttribute("href", meta.keyUrl);
        keyLink.setAttribute("target", "_blank");
        keyLink.setAttribute("rel", "noopener noreferrer");
        keyLink.textContent = meta.keyLinkLabel || meta.keyUrl;
        linksRow.appendChild(keyLink);
      }
      if (meta.keyUrl && meta.hintUrl && typeof doc.createTextNode === "function") {
        linksRow.appendChild(doc.createTextNode(" · "));
      }
      if (meta.hintUrl) {
        const hintLink = doc.createElement("a");
        hintLink.className = "llm-guide-link";
        hintLink.setAttribute("href", meta.hintUrl);
        hintLink.setAttribute("target", "_blank");
        hintLink.setAttribute("rel", "noopener noreferrer");
        hintLink.textContent = meta.hintLinkLabel || meta.hintUrl;
        linksRow.appendChild(hintLink);
      }
      guideEl.appendChild(linksRow);
    }

    if (meta.hint) {
      const hintEl = doc.createElement("p");
      hintEl.className = "llm-guide-hint";
      hintEl.textContent = meta.hint;
      guideEl.appendChild(hintEl);
    }
  }

  function syncPlaceholders(providerId) {
    const meta = LLM_PROVIDERS[providerId] ?? LLM_PROVIDERS.gemini;
    if (endpointEl) endpointEl.placeholder = meta.defaultEndpoint;
    if (modelEl) modelEl.placeholder = meta.defaultModel;
    if (apiKeyEl) {
      apiKeyEl.placeholder = formatApiKeyPlaceholder(meta);
    }
    renderGuide(meta.id);
  }

  function notifyChange() {
    if (destroyed || typeof onChange !== "function") return;
    onChange(readConfig());
  }

  function readConfig() {
    const provider = providerEl?.value ?? "gemini";
    const meta = LLM_PROVIDERS[provider] ?? LLM_PROVIDERS.gemini;
    return sanitizeLlmConfig({
      provider,
      endpointUrl: (endpointEl?.value ?? "").trim() || meta.defaultEndpoint,
      model: (modelEl?.value ?? "").trim() || meta.defaultModel,
      apiKey: (apiKeyEl?.value ?? "").trim(),
    });
  }

  function syncForm(cfg) {
    const safe = sanitizeLlmConfig(cfg);
    const meta = LLM_PROVIDERS[safe.provider] ?? LLM_PROVIDERS.gemini;
    prevProviderId = meta.id;
    if (providerEl) providerEl.value = meta.id;
    if (endpointEl) endpointEl.value = safe.endpointUrl || meta.defaultEndpoint;
    if (modelEl) modelEl.value = safe.model || meta.defaultModel;
    if (apiKeyEl) apiKeyEl.value = safe.apiKey || "";
    syncPlaceholders(meta.id);
  }

  function clearApiKey() {
    if (apiKeyEl) apiKeyEl.value = "";
  }

  listen(providerEl, "change", () => {
    const nextId = providerEl?.value ?? "gemini";
    const prevMeta = LLM_PROVIDERS[prevProviderId] ?? LLM_PROVIDERS.gemini;
    const nextMeta = LLM_PROVIDERS[nextId] ?? LLM_PROVIDERS.gemini;
    if (
      endpointEl &&
      (!endpointEl.value.trim() || endpointEl.value.trim() === prevMeta.defaultEndpoint)
    ) {
      endpointEl.value = nextMeta.defaultEndpoint;
    }
    if (modelEl && (!modelEl.value.trim() || modelEl.value.trim() === prevMeta.defaultModel)) {
      modelEl.value = nextMeta.defaultModel;
    }
    prevProviderId = nextMeta.id;
    syncPlaceholders(nextMeta.id);
    notifyChange();
  });

  for (const field of [endpointEl, modelEl, apiKeyEl]) {
    listen(field, "input", notifyChange);
    listen(field, "change", notifyChange);
  }

  if (testBtn && typeof testConnectionFn === "function") {
    listen(testBtn, "click", async () => {
      if (testing || destroyed) return;
      testing = true;
      testBtn.disabled = true;
      onError?.("");
      if (statusEl) statusEl.textContent = "Testing connection...";
      try {
        const res = await testConnectionFn(readConfig());
        if (destroyed) return;
        if (res?.ok) {
          if (statusEl) statusEl.textContent = res.message || "Connection verified.";
        } else {
          const errMsg = res?.error || "Connection test failed.";
          onError?.(errMsg);
          if (statusEl) statusEl.textContent = errMsg;
        }
      } catch (err) {
        if (destroyed) return;
        const errMsg = err && typeof err === "object" && "message" in err
          ? String(err.message)
          : "Connection test failed.";
        onError?.(errMsg);
        if (statusEl) statusEl.textContent = errMsg;
      } finally {
        testing = false;
        if (testBtn) testBtn.disabled = false;
      }
    });
  }

  if (clearKeyBtn) {
    listen(clearKeyBtn, "click", async () => {
      onError?.("");
      clearApiKey();
      await onClearKey?.();
      if (destroyed) return;
      notifyChange();
      if (statusEl) statusEl.textContent = clearStatusText;
    });
  }

  if (initialConfig) {
    syncForm(initialConfig);
  } else {
    syncPlaceholders(providerEl?.value ?? "gemini");
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      fn?.();
    }
    if (clearOnDestroy) {
      clearApiKey();
    }
  }

  return {
    syncPlaceholders,
    readConfig,
    syncForm,
    clearApiKey,
    destroy,
  };
}

/**
 * Executes custom shader LLM generation, static validation repair, cancellation,
 * and connection tests directly inside a web page via `shader-llm-client.js`.
 *
 * @param {DirectLlmRunnerOptions} options
 * @returns {DirectLlmRunner}
 */
export function createDirectLlmRunner(options) {
  const {
    getConfig,
    generateShaderFn = generateShader,
    testConnectionFn = testLlmConnection,
    onStageChange = null,
  } = options;

  /** @type {AbortController | null} */
  let activeController = null;

  function beginRequest() {
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
    const controller = new AbortController();
    activeController = controller;
    return controller;
  }

  function finishRequest(controller) {
    if (activeController === controller) {
      activeController = null;
    }
  }

  async function generate({ prompt, onStageChange: callOnStageChange = null }) {
    const controller = beginRequest();
    const config = sanitizeLlmConfig(getConfig());
    try {
      let result = await generateShaderFn({
        config,
        prompt,
        onStageChange: callOnStageChange ?? onStageChange,
        signal: controller.signal,
      });

      if (
        !result.ok &&
        result.code === "INVALID_GLSL" &&
        result.rawGlsl &&
        !controller.signal.aborted
      ) {
        result = await generateShaderFn({
          config,
          prompt,
          refinedPrompt: typeof result.refinedPrompt === "string" ? result.refinedPrompt : "",
          repairContext: {
            brokenGlsl: result.rawGlsl,
            compilerError: result.error,
            attempt: 1,
          },
          signal: controller.signal,
        });
      }

      return formatNetworkError(result, config);
    } finally {
      finishRequest(controller);
    }
  }

  async function repair({ prompt, brokenGlsl, compilerError, attempt, refinedPrompt = "" }) {
    const controller = beginRequest();
    const config = sanitizeLlmConfig(getConfig());
    try {
      const result = await generateShaderFn({
        config,
        prompt,
        refinedPrompt,
        repairContext: {
          brokenGlsl: String(brokenGlsl ?? ""),
          compilerError: String(compilerError ?? ""),
          attempt,
        },
        signal: controller.signal,
      });
      return formatNetworkError(result, config);
    } finally {
      finishRequest(controller);
    }
  }

  async function testConnection(configOverride) {
    const config = sanitizeLlmConfig(configOverride ?? getConfig());
    const result = await testConnectionFn({ config });
    return formatNetworkError(result, config);
  }

  function cancel() {
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
  }

  function destroy() {
    cancel();
  }

  return {
    generate,
    repair,
    testConnection,
    cancel,
    destroy,
  };
}

/**
 * Mounts the shared Custom shader tab controller handling prompt editing,
 * starter chips, LLM generation with 2-retry GPU compile-error repair,
 * cancellation, revert, and manual GLSL editing.
 *
 * @param {CustomShaderPanelOptions} options
 * @returns {CustomShaderPanelHandle}
 */
export function createCustomShaderPanel(options) {
  const doc = options.doc ?? (typeof document !== "undefined" ? document : null);
  const el = options.elements ?? {};
  const {
    compileShader,
    getCompiledShader,
    getTitleFallback = () => "",
    loadLlmConfig,
    requestGenerate,
    requestRepair,
    requestCancel,
    saveRecord,
    saveGenState,
    onShaderActivated,
    onSetupLlm = null,
    showError,
    onAfterSync = null,
    configuredIdleText =
      "Using starter crystal shader. Describe an avatar above and click Generate Avatar.",
    unconfiguredIdleText =
      "Start with a free Google Gemini API key (BYOK) or local Ollama in Setup & Privacy to generate custom avatars.",
    unconfiguredErrorText =
      "Configure an LLM provider first (free Google Gemini API key BYOK or local Ollama) in Setup & Privacy.",
    unavailableWorkerText = "LLM generation requires the extension background service worker.",
  } = options;

  /** @type {CustomShaderRecordState} */
  let record = { ...EMPTY_RECORD, ...(options.initialRecord ?? {}) };
  /** @type {CustomGenStateSnapshot} */
  let genState = { ...EMPTY_GEN_STATE, ...(options.initialGenState ?? {}) };
  let llmConfig = options.initialLlmConfig ??
    { provider: "gemini", endpointUrl: "", model: "", apiKey: "" };
  let promptDraft = record.prompt || "";
  let promotedRequestId = "";
  let destroyed = false;
  /** @type {Array<() => void>} */
  const cleanups = [];

  function listen(target, type, fn) {
    if (!target || typeof target.addEventListener !== "function") return;
    target.addEventListener(type, fn);
    cleanups.push(() => target.removeEventListener?.(type, fn));
  }

  function isBusy() {
    return (
      genState.status === "refining" ||
      genState.status === "generating" ||
      genState.status === "repairing"
    );
  }

  function syncUI() {
    if (el.promptEl) {
      if (doc?.activeElement !== el.promptEl && el.promptEl.value !== promptDraft) {
        el.promptEl.value = promptDraft;
      }
      if (el.promptCountEl) {
        el.promptCountEl.textContent = `${promptDraft.length}/${MAX_CUSTOM_PROMPT_LENGTH}`;
      }
    }

    const busy = isBusy();
    if (el.generateBtn) {
      el.generateBtn.disabled = busy;
      el.generateBtn.textContent = genState.status === "repairing"
        ? "Repairing..."
        : genState.status === "refining"
        ? "Refining..."
        : genState.status === "generating"
        ? "Generating..."
        : "Generate Avatar";
    }
    if (el.cancelBtn) {
      el.cancelBtn.hidden = !busy;
    }
    if (el.revertBtn) {
      el.revertBtn.hidden = !record.previousGlsl || busy;
    }
    if (el.setupLlmBtn) {
      el.setupLlmBtn.hidden = isLlmConfigured(llmConfig);
    }
    if (el.genStatusEl) {
      if (genState.status === "refining") {
        el.genStatusEl.textContent = "Refining avatar prompt for GLSL...";
      } else if (genState.status === "generating") {
        el.genStatusEl.textContent = "Generating GLSL shader via LLM...";
      } else if (genState.status === "repairing") {
        el.genStatusEl.textContent = "Repairing GLSL compile errors...";
      } else if (genState.status === "error" && genState.error) {
        el.genStatusEl.textContent = genState.error;
      } else if (record.glsl) {
        el.genStatusEl.textContent = "Custom AI shader active.";
      } else {
        el.genStatusEl.textContent = isLlmConfigured(llmConfig)
          ? configuredIdleText
          : unconfiguredIdleText;
      }
    }
    if (el.glslEditorEl && doc?.activeElement !== el.glslEditorEl) {
      el.glslEditorEl.value = record.glsl || DEFAULT_CUSTOM_FRAGMENT_SHADER;
    }
  }

  function notifySync() {
    if (typeof onAfterSync === "function") {
      onAfterSync();
    } else {
      syncUI();
    }
  }

  async function compileAndPromoteCandidate(
    candidateGlsl,
    promptText,
    requestId,
    attempt = 0,
    refinedPrompt = "",
  ) {
    if (!candidateGlsl) {
      return { ok: false, error: "WebGL2 preview engine is unavailable." };
    }

    const compileRes = compileShader(candidateGlsl);
    if (compileRes.ok) {
      promotedRequestId = requestId;
      const compiledGlsl = getCompiledShader() || candidateGlsl;
      const prevGlsl = record.glsl && record.glsl !== compiledGlsl
        ? record.glsl
        : record.previousGlsl;
      const title = deriveTitleFromPrompt(promptText);
      const now = Date.now();
      record = await saveRecord({
        glsl: compiledGlsl,
        previousGlsl: prevGlsl,
        prompt: promptText,
        title,
        updatedAt: now,
        status: "ready",
      });
      genState = await saveGenState({
        status: "idle",
        requestId: "",
        attempt: 0,
        error: "",
        candidateGlsl: "",
        prompt: promptText,
      });
      await onShaderActivated({ prompt: promptText, title, updatedAt: now, glsl: compiledGlsl });
      showError("");
      notifySync();
      if (el.genStatusEl) {
        el.genStatusEl.textContent = "Custom shader compiled and applied live!";
      }
      return { ok: true };
    }

    const compilerError = compileRes.error || "WebGL2 GLSL compilation failed.";
    if (attempt < 2) {
      genState = {
        ...genState,
        status: "repairing",
        attempt: attempt + 1,
        error: compilerError,
      };
      notifySync();
      if (el.genStatusEl) {
        el.genStatusEl.textContent = `Shader compile error — repairing (${attempt + 1}/2)...`;
      }
      const repairResp = await requestRepair({
        requestId: `${requestId}-r${attempt + 1}`,
        prompt: promptText,
        brokenGlsl: candidateGlsl,
        compilerError,
        attempt: attempt + 1,
        refinedPrompt,
      });
      if (destroyed) {
        return { ok: false, error: compilerError };
      }
      if (repairResp?.ok && repairResp.glsl) {
        const nextRefined = typeof repairResp.refinedPrompt === "string" && repairResp.refinedPrompt
          ? repairResp.refinedPrompt
          : refinedPrompt;
        return await compileAndPromoteCandidate(
          repairResp.glsl,
          promptText,
          requestId,
          attempt + 1,
          nextRefined,
        );
      }
      const repairErr = repairResp?.error || compilerError;
      compileShader(record.glsl || DEFAULT_CUSTOM_FRAGMENT_SHADER);
      genState = await saveGenState({
        status: "error",
        requestId,
        attempt: attempt + 1,
        error: repairErr,
        candidateGlsl: "",
        prompt: promptText,
      });
      showError(repairErr);
      notifySync();
      return { ok: false, error: repairErr };
    }

    compileShader(record.glsl || DEFAULT_CUSTOM_FRAGMENT_SHADER);
    const hardFailMsg = `Shader failed to compile after 2 repair attempts: ${compilerError}`;
    genState = await saveGenState({
      status: "error",
      requestId,
      attempt,
      error: hardFailMsg,
      candidateGlsl: "",
      prompt: promptText,
    });
    showError(hardFailMsg);
    notifySync();
    return { ok: false, error: hardFailMsg };
  }

  listen(el.promptEl, "input", () => {
    promptDraft = String(el.promptEl?.value ?? "").slice(0, MAX_CUSTOM_PROMPT_LENGTH);
    if (el.promptCountEl) {
      el.promptCountEl.textContent = `${promptDraft.length}/${MAX_CUSTOM_PROMPT_LENGTH}`;
    }
  });

  listen(el.presetsEl, "click", (e) => {
    const target = /** @type {HTMLElement | null} */ (e.target);
    const chip = target?.closest?.("[data-prompt]") ?? (target?.dataset?.prompt ? target : null);
    const preset = chip?.dataset?.prompt ?? chip?.getAttribute?.("data-prompt");
    if (typeof preset === "string" && preset.trim()) {
      promptDraft = preset.trim().slice(0, MAX_CUSTOM_PROMPT_LENGTH);
      if (el.promptEl) el.promptEl.value = promptDraft;
      if (el.promptCountEl) {
        el.promptCountEl.textContent = `${promptDraft.length}/${MAX_CUSTOM_PROMPT_LENGTH}`;
      }
      el.promptEl?.focus?.();
    }
  });

  listen(el.setupLlmBtn, "click", () => {
    onSetupLlm?.();
  });

  listen(el.generateBtn, "click", async () => {
    if (isBusy() || destroyed) return;
    showError("");
    const promptText = (el.promptEl?.value ?? promptDraft).trim().slice(
      0,
      MAX_CUSTOM_PROMPT_LENGTH,
    );
    promptDraft = promptText;
    if (!promptText) {
      showError("Please describe your avatar before generating.");
      el.promptEl?.focus?.();
      return;
    }

    llmConfig = await loadLlmConfig();
    if (destroyed) return;
    if (!isLlmConfigured(llmConfig)) {
      showError(unconfiguredErrorText);
      if (el.setupLlmBtn) el.setupLlmBtn.hidden = false;
      return;
    }

    const requestId = `gen-${Date.now()}`;
    genState = {
      status: "refining",
      requestId,
      attempt: 1,
      error: "",
      candidateGlsl: "",
      prompt: promptText,
      updatedAt: Date.now(),
    };
    notifySync();

    let resp = null;
    try {
      resp = await requestGenerate({ requestId, prompt: promptText });
    } catch (err) {
      if (destroyed) return;
      const msg = err && typeof err === "object" && "message" in err
        ? String(err.message)
        : "Background worker communication failed.";
      genState = { ...genState, status: "error", error: msg };
      showError(msg);
      notifySync();
      return;
    }

    if (destroyed) return;

    if (!resp) {
      genState = { ...genState, status: "error", error: unavailableWorkerText };
      showError(unavailableWorkerText);
      notifySync();
      return;
    }

    if (resp.ok && resp.glsl) {
      const refinedPrompt = typeof resp.refinedPrompt === "string" ? resp.refinedPrompt : "";
      await compileAndPromoteCandidate(resp.glsl, promptText, requestId, 0, refinedPrompt);
      return;
    }

    if (resp.code === "ABORTED") {
      genState = { ...EMPTY_GEN_STATE };
      notifySync();
      return;
    }

    const errMsg = resp.error || "Failed to generate custom shader.";
    genState = { ...genState, status: "error", error: errMsg };
    showError(errMsg);
    notifySync();
  });

  listen(el.cancelBtn, "click", async () => {
    await requestCancel();
    if (destroyed) return;
    genState = await saveGenState({ ...EMPTY_GEN_STATE });
    notifySync();
  });

  listen(el.revertBtn, "click", async () => {
    if (!record.previousGlsl || destroyed) return;
    const revertTarget = record.previousGlsl;
    const res = compileShader(revertTarget);
    if (!res.ok) {
      showError(res.error || "Failed to revert to previous shader.");
      return;
    }
    showError("");
    const now = Date.now();
    const title = record.title || "Reverted Avatar";
    record = await saveRecord({
      glsl: revertTarget,
      previousGlsl: record.glsl,
      prompt: record.prompt,
      title,
      updatedAt: now,
      status: "ready",
    });
    await onShaderActivated({
      prompt: record.prompt,
      title,
      updatedAt: now,
      glsl: revertTarget,
      revertOnly: true,
    });
    notifySync();
    if (el.genStatusEl) {
      el.genStatusEl.textContent = "Reverted to previous custom shader.";
    }
  });

  listen(el.applyGlslBtn, "click", async () => {
    if (!el.glslEditorEl || destroyed) return;
    const rawCode = String(el.glslEditorEl.value ?? "");
    const res = compileShader(rawCode);
    if (!res.ok) {
      showError(res.error || "Invalid GLSL shader.");
      return;
    }
    showError("");
    const compiledGlsl = getCompiledShader() || rawCode.trim();
    const prevGlsl = record.glsl && record.glsl !== compiledGlsl
      ? record.glsl
      : record.previousGlsl;
    const now = Date.now();
    const title = getTitleFallback() || deriveTitleFromPrompt(promptDraft);
    record = await saveRecord({
      glsl: compiledGlsl,
      previousGlsl: prevGlsl,
      prompt: promptDraft,
      title,
      updatedAt: now,
      status: "ready",
    });
    await onShaderActivated({ prompt: promptDraft, title, updatedAt: now, glsl: compiledGlsl });
    notifySync();
    if (el.genStatusEl) {
      el.genStatusEl.textContent = "Manual GLSL compiled and applied live!";
    }
  });

  listen(el.resetGlslBtn, "click", async () => {
    showError("");
    compileShader("");
    record = await saveRecord({
      glsl: "",
      previousGlsl: record.glsl || record.previousGlsl,
      prompt: promptDraft,
      title: "",
      updatedAt: Date.now(),
      status: "empty",
    });
    if (el.glslEditorEl) {
      el.glslEditorEl.value = DEFAULT_CUSTOM_FRAGMENT_SHADER;
    }
    notifySync();
  });

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      fn?.();
    }
  }

  return {
    getRecord: () => ({ ...record }),
    setRecord: (next) => {
      record = { ...EMPTY_RECORD, ...(next ?? {}) };
    },
    getGenState: () => ({ ...genState }),
    setGenState: (next) => {
      genState = { ...EMPTY_GEN_STATE, ...(next ?? {}) };
    },
    getLlmConfig: () => llmConfig,
    setLlmConfig: (next) => {
      llmConfig = next ?? { provider: "gemini", endpointUrl: "", model: "", apiKey: "" };
    },
    getPromptDraft: () => promptDraft,
    setPromptDraft: (next) => {
      promptDraft = String(next ?? "").slice(0, MAX_CUSTOM_PROMPT_LENGTH);
    },
    getPromotedRequestId: () => promotedRequestId,
    syncUI,
    compileAndPromoteCandidate,
    destroy,
  };
}
