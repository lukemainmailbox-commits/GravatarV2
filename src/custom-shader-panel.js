import { DEFAULT_CUSTOM_FRAGMENT_SHADER } from "./shaders/avatar-shaders.js";
import { MAX_CUSTOM_PROMPT_LENGTH } from "./shaders/custom-shader-validator.js";
import {
  CUSTOM_MODEL_OPTION_VALUE,
  generateShader,
  getModelOptionsForEndpoint,
  getSessionLlmUsage,
  LLM_PROVIDERS,
  sanitizeLlmConfig,
  suggestFallbackModels,
  testLlmConnection,
} from "./llm/shader-llm-client.js";
import {
  DEFAULT_GENERATION_PROMPT_MODE,
  GENERATION_PROMPT_MODES,
  sanitizeGenerationPromptMode,
} from "./llm/shader-prompt.js";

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
 * @property {HTMLSelectElement | null} [promptModeEl]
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
 * @property {(params: { requestId: string, prompt: string, promptMode: import("./llm/shader-prompt.js").GenerationPromptMode }) => Promise<any>} requestGenerate
 * @property {(params: { requestId: string, prompt: string, brokenGlsl: string, compilerError: string, attempt: number, refinedPrompt?: string, promptMode: import("./llm/shader-prompt.js").GenerationPromptMode }) => Promise<any>} requestRepair
 * @property {() => Promise<any>} requestCancel
 * @property {(record: CustomShaderRecordState) => Promise<CustomShaderRecordState>} saveRecord
 * @property {(state: CustomGenStateSnapshot) => Promise<CustomGenStateSnapshot>} saveGenState
 * @property {(payload: { prompt: string, title: string, updatedAt: number, glsl: string, revertOnly?: boolean }) => Promise<any>} onShaderActivated
 * @property {(context?: { reason?: string, suggestedModel?: string | null }) => void} [onSetupLlm]
 * @property {(msg: string) => void} showError
 * @property {() => void} [onAfterSync]
 * @property {string} [configuredIdleText]
 * @property {string} [unconfiguredIdleText]
 * @property {string} [unconfiguredErrorText]
 * @property {string} [unavailableWorkerText]
 * @property {Partial<CustomShaderRecordState>} [initialRecord]
 * @property {Partial<CustomGenStateSnapshot>} [initialGenState]
 * @property {any} [initialLlmConfig]
 * @property {import("./llm/shader-prompt.js").GenerationPromptMode} [initialPromptMode]
 * @property {((mode: import("./llm/shader-prompt.js").GenerationPromptMode) => void) | null} [onPromptModeChange]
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
 * @property {() => import("./llm/shader-prompt.js").GenerationPromptMode} getPromptMode
 * @property {(next: import("./llm/shader-prompt.js").GenerationPromptMode) => void} setPromptMode
 * @property {() => string} getPromotedRequestId
 * @property {() => void} syncUI
 * @property {(candidateGlsl: string, promptText: string, requestId: string, attempt?: number, refinedPrompt?: string, promptMode?: import("./llm/shader-prompt.js").GenerationPromptMode) => Promise<{ ok: boolean, error?: string }>} compileAndPromoteCandidate
 * @property {() => void} destroy
 */

/**
 * Options for {@link bindLlmConfigForm}.
 * @typedef {Object} LlmConfigFormOptions
 * @property {HTMLSelectElement | null} [providerEl]
 * @property {HTMLInputElement | null} [endpointEl]
 * @property {HTMLSelectElement | null} [modelSelectEl]
 * @property {HTMLElement | null} [modelCustomRowEl]
 * @property {HTMLInputElement | null} [modelEl]
 * @property {HTMLInputElement | null} [apiKeyEl]
 * @property {HTMLElement | null} [guideEl]
 * @property {HTMLElement | null} [usageEl]
 * @property {HTMLElement | null} [limitBannerEl]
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
 * @property {(usageSnapshot?: import("./llm/shader-llm-client.js").LlmSessionUsageSnapshot | null) => void} syncUsage
 * @property {() => void} clearApiKey
 * @property {() => void} destroy
 */

/**
 * Options for {@link createDirectLlmRunner}.
 * @typedef {Object} DirectLlmRunnerOptions
 * @property {() => any} getConfig
 * @property {typeof generateShader} [generateShaderFn]
 * @property {typeof testLlmConnection} [testConnectionFn]
 * @property {((stage: "refining" | "sleeping" | "generating" | "repairing") => void) | null} [onStageChange]
 */

/**
 * In-page LLM execution handle returned by {@link createDirectLlmRunner}.
 * @typedef {Object} DirectLlmRunner
 * @property {(params: { prompt: string, promptMode?: import("./llm/shader-prompt.js").GenerationPromptMode, onStageChange?: ((stage: "refining" | "sleeping" | "generating" | "repairing") => void) | null }) => Promise<any>} generate
 * @property {(params: { prompt: string, brokenGlsl: string, compilerError: string, attempt: number, refinedPrompt?: string, promptMode?: import("./llm/shader-prompt.js").GenerationPromptMode, onStageChange?: ((stage: "refining" | "sleeping" | "generating" | "repairing") => void) | null }) => Promise<any>} repair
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

function clearNode(node) {
  if (!node) return;
  if (typeof node.replaceChildren === "function") {
    node.replaceChildren();
  } else {
    node.textContent = "";
  }
}

function findModelUsageEntry(snapshot, provider, model) {
  if (!snapshot || !Array.isArray(snapshot.byModel)) return null;
  const normalized = provider === "gemini" && typeof model === "string"
    ? model.replace(/^models\//i, "")
    : model;
  return snapshot.byModel.find((e) => e && e.provider === provider && e.model === normalized) ??
    null;
}

function getEndpointDefaultModel(providerId, endpointUrl) {
  const options = getModelOptionsForEndpoint(providerId, endpointUrl);
  const meta = LLM_PROVIDERS[providerId] ?? LLM_PROVIDERS.gemini;
  return options[0]?.id ?? meta.defaultModel;
}

function formatRateLimitPrompt(resp, config) {
  const provider = resp?.provider || config?.provider || "gemini";
  const model = resp?.model || config?.model || LLM_PROVIDERS[provider]?.defaultModel || "";
  const endpointUrl = config?.endpointUrl || "";
  const usage = resp?.sessionUsage ?? null;
  const modelUsage = findModelUsageEntry(usage, provider, model);
  const reqCount = modelUsage?.requests ?? 0;
  const fallbacks = suggestFallbackModels(provider, model, endpointUrl, usage);
  const suggestedModel = fallbacks.find((opt) => {
    const entry = findModelUsageEntry(usage, provider, opt.id);
    return (entry?.rateLimited ?? 0) === 0;
  })?.id ?? null;

  const parts = [`Rate or usage limit reached on ${model}`];
  if (reqCount > 0) {
    parts.push(`after ${reqCount} session ${reqCount === 1 ? "request" : "requests"}`);
  }
  let message = `${parts.join(" ")}.`;
  if (typeof resp?.retryAfterSeconds === "number" && resp.retryAfterSeconds > 0) {
    message += ` Retry after ${resp.retryAfterSeconds}s.`;
  }
  if (suggestedModel) {
    message += ` Try switching to ${suggestedModel} in LLM Setup.`;
  } else {
    message += " Try switching provider (e.g., local Ollama) or entering a custom model.";
  }
  return { message, provider, model, suggestedModel };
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
    modelSelectEl = null,
    modelCustomRowEl = null,
    modelEl = null,
    apiKeyEl = null,
    guideEl = null,
    usageEl = null,
    limitBannerEl = null,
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
  let prevEndpointUrl = LLM_PROVIDERS.gemini.defaultEndpoint;
  /** @type {import("./llm/shader-llm-client.js").LlmSessionUsageSnapshot | null} */
  let latestUsageSnapshot = null;
  let testing = false;
  let destroyed = false;
  /** @type {Array<() => void>} */
  const cleanups = [];
  /** @type {Array<() => void>} */
  const bannerCleanups = [];

  function listen(el, type, fn) {
    if (!el || typeof el.addEventListener !== "function") return;
    el.addEventListener(type, fn);
    cleanups.push(() => el.removeEventListener?.(type, fn));
  }

  function clearBannerListeners() {
    while (bannerCleanups.length > 0) {
      const fn = bannerCleanups.pop();
      fn?.();
    }
  }

  function formatApiKeyPlaceholder(meta) {
    if (!meta.requiresApiKey) return "Optional for local Ollama";
    const shortLabel = meta.label.replace(/\s*\([^)]*\)\s*/g, "").replace(/\s+API$/i, "").trim();
    return `Enter ${shortLabel} API key`;
  }

  function getDocFor(el) {
    return el?.ownerDocument ?? (typeof document !== "undefined" ? document : null);
  }

  function renderGuide(providerId) {
    if (!guideEl || typeof guideEl.appendChild !== "function") return;
    const doc = getDocFor(guideEl);
    if (!doc || typeof doc.createElement !== "function") return;

    const meta = LLM_PROVIDERS[providerId] ?? LLM_PROVIDERS.gemini;
    clearNode(guideEl);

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

  function renderModelOptions(providerId, endpointUrl, currentModel) {
    const presetOptions = getModelOptionsForEndpoint(providerId, endpointUrl);
    const defaultModel = presetOptions[0]?.id ??
      (LLM_PROVIDERS[providerId] ?? LLM_PROVIDERS.gemini).defaultModel;
    const rawCurrent = typeof currentModel === "string" ? currentModel.trim() : "";
    const effectiveModel = rawCurrent || defaultModel;
    const matchesPreset = presetOptions.some((opt) => opt.id === effectiveModel);

    if (modelSelectEl && typeof modelSelectEl.appendChild === "function") {
      const doc = getDocFor(modelSelectEl);
      if (doc && typeof doc.createElement === "function") {
        clearNode(modelSelectEl);
        for (const preset of presetOptions) {
          const opt = doc.createElement("option");
          opt.value = preset.id;
          opt.textContent = preset.label;
          modelSelectEl.appendChild(opt);
        }
        const customOpt = doc.createElement("option");
        customOpt.value = CUSTOM_MODEL_OPTION_VALUE;
        customOpt.textContent = "Custom model…";
        modelSelectEl.appendChild(customOpt);
      }
      modelSelectEl.value = matchesPreset ? effectiveModel : CUSTOM_MODEL_OPTION_VALUE;
    }

    if (modelCustomRowEl) {
      modelCustomRowEl.hidden = matchesPreset;
    }
    if (modelEl) {
      modelEl.placeholder = defaultModel;
    }
  }

  function renderUsageAndBanner() {
    clearBannerListeners();
    const cfg = readConfig();
    const total = Number(latestUsageSnapshot?.totalRequests) || 0;
    const modelEntry = findModelUsageEntry(latestUsageSnapshot, cfg.provider, cfg.model);
    const modelRequests = Number(modelEntry?.requests) || 0;

    if (usageEl) {
      if (total === 0) {
        usageEl.textContent =
          "Session requests: 0 (each avatar generation uses ~2–5 requests with refinement & auto-repair).";
      } else {
        usageEl.textContent =
          `Session requests: ${modelRequests} on ${cfg.model} (${total} total this session).`;
      }
    }

    if (!limitBannerEl) return;
    if (!modelEntry || (Number(modelEntry.rateLimited) || 0) <= 0) {
      limitBannerEl.hidden = true;
      clearNode(limitBannerEl);
      return;
    }

    const doc = getDocFor(limitBannerEl);
    if (!doc || typeof doc.createElement !== "function") {
      limitBannerEl.hidden = false;
      return;
    }

    clearNode(limitBannerEl);
    const reasonText = modelEntry.lastLimitReason || `Rate limit reached on ${cfg.model}.`;
    const msgEl = doc.createElement("p");
    msgEl.className = "llm-limit-banner-text";
    let fullMsg = reasonText;
    if (typeof modelEntry.retryAfterSeconds === "number" && modelEntry.retryAfterSeconds > 0) {
      fullMsg += ` Retry after ${modelEntry.retryAfterSeconds}s.`;
    }
    fullMsg += ` (${modelRequests} session ${
      modelRequests === 1 ? "request" : "requests"
    } on ${cfg.model}.)`;
    msgEl.textContent = fullMsg;
    limitBannerEl.appendChild(msgEl);

    const availableFallbacks = suggestFallbackModels(
      cfg.provider,
      cfg.model,
      cfg.endpointUrl,
      latestUsageSnapshot,
    ).filter((opt) => {
      const entry = findModelUsageEntry(latestUsageSnapshot, cfg.provider, opt.id);
      return (Number(entry?.rateLimited) || 0) === 0;
    }).slice(0, 2);

    if (availableFallbacks.length > 0) {
      const actionsRow = doc.createElement("div");
      actionsRow.className = "llm-limit-banner-actions";
      for (const fallback of availableFallbacks) {
        const btn = doc.createElement("button");
        btn.setAttribute("type", "button");
        btn.className = "action-btn";
        btn.textContent = `Switch to ${fallback.id}`;
        const onClick = () => {
          if (destroyed) return;
          if (modelEl) modelEl.value = fallback.id;
          if (modelSelectEl) modelSelectEl.value = fallback.id;
          if (modelCustomRowEl) modelCustomRowEl.hidden = true;
          renderUsageAndBanner();
          notifyChange();
        };
        if (typeof btn.addEventListener === "function") {
          btn.addEventListener("click", onClick);
          bannerCleanups.push(() => btn.removeEventListener?.("click", onClick));
        }
        actionsRow.appendChild(btn);
      }
      limitBannerEl.appendChild(actionsRow);
    } else {
      const guidanceEl = doc.createElement("p");
      guidanceEl.className = "llm-limit-banner-hint";
      guidanceEl.textContent =
        "All preset models on this provider are rate-limited. Switch to another provider (e.g., local Ollama) or enter a custom model.";
      limitBannerEl.appendChild(guidanceEl);
    }

    limitBannerEl.hidden = false;
  }

  function syncPlaceholders(providerId) {
    const meta = LLM_PROVIDERS[providerId] ?? LLM_PROVIDERS.gemini;
    const endpointUrl = (endpointEl?.value ?? "").trim() || meta.defaultEndpoint;
    if (endpointEl) endpointEl.placeholder = meta.defaultEndpoint;
    if (modelEl) modelEl.placeholder = getEndpointDefaultModel(meta.id, endpointUrl);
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
    const endpointUrl = (endpointEl?.value ?? "").trim() || meta.defaultEndpoint;
    const typedModel = (modelEl?.value ?? "").trim();
    const selectVal = modelSelectEl?.value && modelSelectEl.value !== CUSTOM_MODEL_OPTION_VALUE
      ? String(modelSelectEl.value).trim()
      : "";
    const resolvedModel = typedModel || selectVal || getEndpointDefaultModel(meta.id, endpointUrl);
    return sanitizeLlmConfig({
      provider,
      endpointUrl,
      model: resolvedModel,
      apiKey: (apiKeyEl?.value ?? "").trim(),
    });
  }

  function syncForm(cfg) {
    const safe = sanitizeLlmConfig(cfg);
    const meta = LLM_PROVIDERS[safe.provider] ?? LLM_PROVIDERS.gemini;
    const endpointUrl = safe.endpointUrl || meta.defaultEndpoint;
    const model = safe.model || getEndpointDefaultModel(meta.id, endpointUrl);
    prevProviderId = meta.id;
    prevEndpointUrl = endpointUrl;
    if (providerEl) providerEl.value = meta.id;
    if (endpointEl) endpointEl.value = endpointUrl;
    if (modelEl) modelEl.value = model;
    if (apiKeyEl) apiKeyEl.value = safe.apiKey || "";
    renderModelOptions(meta.id, endpointUrl, model);
    syncPlaceholders(meta.id);
    renderUsageAndBanner();
  }

  function syncUsage(usageSnapshot = null) {
    latestUsageSnapshot = usageSnapshot ?? null;
    renderUsageAndBanner();
  }

  function clearApiKey() {
    if (apiKeyEl) apiKeyEl.value = "";
  }

  listen(providerEl, "change", () => {
    const nextId = providerEl?.value ?? "gemini";
    const prevMeta = LLM_PROVIDERS[prevProviderId] ?? LLM_PROVIDERS.gemini;
    const nextMeta = LLM_PROVIDERS[nextId] ?? LLM_PROVIDERS.gemini;
    const prevPresets = getModelOptionsForEndpoint(prevMeta.id, prevEndpointUrl);

    if (
      endpointEl &&
      (!endpointEl.value.trim() || endpointEl.value.trim() === prevMeta.defaultEndpoint)
    ) {
      endpointEl.value = nextMeta.defaultEndpoint;
    }

    const nextEndpointUrl = (endpointEl?.value ?? "").trim() || nextMeta.defaultEndpoint;
    const currentModel = (modelEl?.value ?? "").trim();
    const isPrevPreset = !currentModel || prevPresets.some((opt) => opt.id === currentModel);
    const nextModel = isPrevPreset
      ? getEndpointDefaultModel(nextMeta.id, nextEndpointUrl)
      : currentModel;
    if (modelEl && isPrevPreset) {
      modelEl.value = nextModel;
    }

    prevProviderId = nextMeta.id;
    prevEndpointUrl = nextEndpointUrl;
    renderModelOptions(nextMeta.id, nextEndpointUrl, nextModel);
    syncPlaceholders(nextMeta.id);
    renderUsageAndBanner();
    notifyChange();
  });

  listen(modelSelectEl, "change", () => {
    const val = modelSelectEl?.value ?? "";
    if (val === CUSTOM_MODEL_OPTION_VALUE) {
      if (modelCustomRowEl) modelCustomRowEl.hidden = false;
      modelEl?.focus?.();
    } else {
      if (modelEl) modelEl.value = val;
      if (modelCustomRowEl) modelCustomRowEl.hidden = true;
    }
    renderUsageAndBanner();
    notifyChange();
  });

  const handleEndpointChange = () => {
    const providerId = providerEl?.value ?? prevProviderId;
    const meta = LLM_PROVIDERS[providerId] ?? LLM_PROVIDERS.gemini;
    const nextEndpointUrl = (endpointEl?.value ?? "").trim() || meta.defaultEndpoint;
    if (providerId === "custom" && nextEndpointUrl !== prevEndpointUrl) {
      const prevPresets = getModelOptionsForEndpoint("custom", prevEndpointUrl);
      const nextPresets = getModelOptionsForEndpoint("custom", nextEndpointUrl);
      const currentModel = (modelEl?.value ?? "").trim();
      const usingCustomOption = modelSelectEl?.value === CUSTOM_MODEL_OPTION_VALUE;
      const isPrevPreset = !currentModel || prevPresets.some((opt) => opt.id === currentModel);
      const changedPresetList = prevPresets[0]?.id !== nextPresets[0]?.id;
      const nextModel = changedPresetList && isPrevPreset && !usingCustomOption
        ? nextPresets[0].id
        : currentModel || nextPresets[0].id;
      if (modelEl && changedPresetList && isPrevPreset && !usingCustomOption) {
        modelEl.value = nextModel;
      }
      renderModelOptions("custom", nextEndpointUrl, nextModel);
      if (modelEl) modelEl.placeholder = nextPresets[0].id;
      prevEndpointUrl = nextEndpointUrl;
      renderUsageAndBanner();
    } else {
      prevEndpointUrl = nextEndpointUrl;
    }
    notifyChange();
  };

  listen(endpointEl, "input", handleEndpointChange);
  listen(endpointEl, "change", handleEndpointChange);

  const handleModelInput = () => {
    renderUsageAndBanner();
    notifyChange();
  };
  listen(modelEl, "input", handleModelInput);
  listen(modelEl, "change", handleModelInput);

  listen(apiKeyEl, "input", notifyChange);
  listen(apiKeyEl, "change", notifyChange);

  if (testBtn && typeof testConnectionFn === "function") {
    listen(testBtn, "click", async () => {
      if (testing || destroyed) return;
      testing = true;
      testBtn.disabled = true;
      onError?.("");
      if (statusEl) statusEl.textContent = "Testing connection...";
      const attemptedCfg = readConfig();
      try {
        const res = await testConnectionFn(attemptedCfg);
        if (destroyed) return;
        if (res?.sessionUsage) {
          syncUsage(res.sessionUsage);
        } else if (res?.code === "RATE_LIMIT" || res?.limitReached) {
          syncUsage({
            totalRequests: 1,
            byModel: [
              {
                provider: res.provider || attemptedCfg.provider,
                model: res.model || attemptedCfg.model,
                requests: 1,
                succeeded: 0,
                rateLimited: 1,
                lastStatus: "rate_limited",
                lastLimitReason: res.error || "Rate limit exceeded",
                retryAfterSeconds: res.retryAfterSeconds ?? null,
                lastRequestAt: Date.now(),
              },
            ],
            lastRateLimited: null,
          });
        }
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
    const startProvider = providerEl?.value ?? "gemini";
    const meta = LLM_PROVIDERS[startProvider] ?? LLM_PROVIDERS.gemini;
    const startEndpoint = (endpointEl?.value ?? "").trim() || meta.defaultEndpoint;
    const startModel = (modelEl?.value ?? "").trim() ||
      getEndpointDefaultModel(meta.id, startEndpoint);
    prevProviderId = meta.id;
    prevEndpointUrl = startEndpoint;
    renderModelOptions(meta.id, startEndpoint, startModel);
    syncPlaceholders(meta.id);
    renderUsageAndBanner();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    clearBannerListeners();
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
    syncUsage,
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

  async function generate({
    prompt,
    promptMode = DEFAULT_GENERATION_PROMPT_MODE,
    onStageChange: callOnStageChange = null,
  }) {
    const controller = beginRequest();
    const config = sanitizeLlmConfig(getConfig());
    const stageCallback = callOnStageChange ?? onStageChange;
    const safePromptMode = sanitizeGenerationPromptMode(promptMode);
    try {
      let result = await generateShaderFn({
        config,
        prompt,
        promptMode: safePromptMode,
        onStageChange: stageCallback,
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
          promptMode: safePromptMode,
          onStageChange: stageCallback,
          repairContext: {
            brokenGlsl: result.rawGlsl,
            compilerError: result.error,
            attempt: 1,
          },
          signal: controller.signal,
        });
      }

      return { ...formatNetworkError(result, config), sessionUsage: getSessionLlmUsage() };
    } finally {
      finishRequest(controller);
    }
  }

  async function repair({
    prompt,
    brokenGlsl,
    compilerError,
    attempt,
    refinedPrompt = "",
    promptMode = DEFAULT_GENERATION_PROMPT_MODE,
    onStageChange: callOnStageChange = null,
  }) {
    const controller = beginRequest();
    const config = sanitizeLlmConfig(getConfig());
    try {
      const result = await generateShaderFn({
        config,
        prompt,
        refinedPrompt,
        promptMode: sanitizeGenerationPromptMode(promptMode),
        onStageChange: callOnStageChange ?? onStageChange,
        repairContext: {
          brokenGlsl: String(brokenGlsl ?? ""),
          compilerError: String(compilerError ?? ""),
          attempt,
        },
        signal: controller.signal,
      });
      return { ...formatNetworkError(result, config), sessionUsage: getSessionLlmUsage() };
    } finally {
      finishRequest(controller);
    }
  }

  async function testConnection(configOverride) {
    const config = sanitizeLlmConfig(configOverride ?? getConfig());
    const result = await testConnectionFn({ config });
    return { ...formatNetworkError(result, config), sessionUsage: getSessionLlmUsage() };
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
    onPromptModeChange = null,
    showError,
    onAfterSync = null,
    configuredIdleText =
      "Using starter fox mask shader. Describe an avatar above and click Generate Avatar.",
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
  const defaultSetupBtnText = el.setupLlmBtn?.textContent ?? "";
  /** @type {{ provider: string, model: string, suggestedModel: string | null } | null} */
  let rateLimitContext = null;
  let promptDraft = record.prompt || "";
  let promptMode = sanitizeGenerationPromptMode(options.initialPromptMode);
  if (el.promptModeEl) {
    el.promptModeEl.value = promptMode;
  }
  let promotedRequestId = "";
  let activeRequestId = genState.requestId || "";
  let inFlightPromotionRequestId = "";
  let requestSeq = 0;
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
      genState.status === "sleeping" ||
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
    if (el.promptModeEl) {
      if (el.promptModeEl.value !== promptMode) {
        el.promptModeEl.value = promptMode;
      }
      el.promptModeEl.disabled = busy;
    }
    if (el.generateBtn) {
      el.generateBtn.disabled = busy;
      el.generateBtn.textContent = genState.status === "repairing"
        ? "Repairing..."
        : genState.status === "refining"
        ? "Refining..."
        : genState.status === "sleeping"
        ? "Sleeping..."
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
      if (rateLimitContext) {
        el.setupLlmBtn.hidden = false;
        el.setupLlmBtn.textContent = "Switch Model in LLM Setup";
      } else {
        el.setupLlmBtn.hidden = isLlmConfigured(llmConfig);
        if (defaultSetupBtnText) {
          el.setupLlmBtn.textContent = defaultSetupBtnText;
        }
      }
    }
    if (el.genStatusEl) {
      if (genState.status === "refining") {
        el.genStatusEl.textContent = "Refining avatar prompt for GLSL...";
      } else if (genState.status === "sleeping") {
        el.genStatusEl.textContent = "Sleeping...";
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
    repairPromptMode = promptMode,
  ) {
    const effectivePromptMode = sanitizeGenerationPromptMode(repairPromptMode);
    if (!candidateGlsl) {
      return { ok: false, error: "WebGL2 preview engine is unavailable." };
    }
    if (destroyed) {
      return { ok: false, error: "Custom shader panel is destroyed." };
    }
    if (requestId && promotedRequestId === requestId) {
      return { ok: true };
    }
    if (requestId && inFlightPromotionRequestId === requestId) {
      return { ok: true };
    }
    if (requestId && activeRequestId && activeRequestId !== requestId) {
      return { ok: false, error: "Superseded by a newer generation request." };
    }
    if (requestId && !activeRequestId) {
      activeRequestId = requestId;
    }
    if (requestId) {
      inFlightPromotionRequestId = requestId;
    }

    const isStale = () => destroyed || Boolean(requestId && activeRequestId !== requestId);

    async function runCompileAttempt(
      glslToCompile,
      currentPrompt,
      currentRequestId,
      currentAttempt,
      currentRefinedPrompt,
    ) {
      if (isStale()) {
        return { ok: false, error: "Superseded by a newer generation request." };
      }

      const compileRes = compileShader(glslToCompile);
      if (compileRes.ok) {
        const compiledGlsl = getCompiledShader() || glslToCompile;
        const prevGlsl = record.glsl && record.glsl !== compiledGlsl
          ? record.glsl
          : record.previousGlsl;
        const title = deriveTitleFromPrompt(currentPrompt);
        const now = Date.now();
        const savedRecord = await saveRecord({
          glsl: compiledGlsl,
          previousGlsl: prevGlsl,
          prompt: currentPrompt,
          title,
          updatedAt: now,
          status: "ready",
        });
        if (isStale()) {
          return { ok: false, error: "Superseded by a newer generation request." };
        }
        promotedRequestId = currentRequestId;
        rateLimitContext = null;
        record = savedRecord;

        const savedGenState = await saveGenState({
          status: "idle",
          requestId: "",
          attempt: 0,
          error: "",
          candidateGlsl: "",
          prompt: currentPrompt,
        });
        if (isStale()) {
          return { ok: false, error: "Superseded by a newer generation request." };
        }
        genState = savedGenState;

        await onShaderActivated({
          prompt: currentPrompt,
          title,
          updatedAt: now,
          glsl: compiledGlsl,
        });
        if (isStale()) {
          return { ok: false, error: "Superseded by a newer generation request." };
        }
        showError("");
        notifySync();
        if (el.genStatusEl) {
          el.genStatusEl.textContent = "Custom shader compiled and applied live!";
        }
        return { ok: true };
      }

      const compilerError = compileRes.error || "WebGL2 GLSL compilation failed.";
      if (currentAttempt < 2) {
        genState = {
          ...genState,
          status: "repairing",
          attempt: currentAttempt + 1,
          error: compilerError,
        };
        notifySync();
        if (el.genStatusEl) {
          el.genStatusEl.textContent = `Shader compile error — repairing (${
            currentAttempt + 1
          }/2)...`;
        }
        const repairResp = await requestRepair({
          requestId: `${currentRequestId}-r${currentAttempt + 1}`,
          prompt: currentPrompt,
          brokenGlsl: glslToCompile,
          compilerError,
          attempt: currentAttempt + 1,
          refinedPrompt: currentRefinedPrompt,
          promptMode: effectivePromptMode,
        });
        if (isStale()) {
          return { ok: false, error: "Superseded by a newer generation request." };
        }
        if (repairResp?.ok && repairResp.glsl) {
          const nextRefined = typeof repairResp.refinedPrompt === "string" &&
              repairResp.refinedPrompt
            ? repairResp.refinedPrompt
            : currentRefinedPrompt;
          return await runCompileAttempt(
            repairResp.glsl,
            currentPrompt,
            currentRequestId,
            currentAttempt + 1,
            nextRefined,
          );
        }
        const isRateLimit = repairResp?.code === "RATE_LIMIT" || repairResp?.limitReached === true;
        let repairErr = repairResp?.error || compilerError;
        if (isRateLimit) {
          const promptInfo = formatRateLimitPrompt(repairResp, llmConfig);
          rateLimitContext = {
            provider: promptInfo.provider,
            model: promptInfo.model,
            suggestedModel: promptInfo.suggestedModel,
          };
          repairErr = promptInfo.message;
        } else {
          rateLimitContext = null;
        }
        compileShader(record.glsl || DEFAULT_CUSTOM_FRAGMENT_SHADER);
        const savedErrState = await saveGenState({
          status: "error",
          requestId: currentRequestId,
          attempt: currentAttempt + 1,
          error: repairErr,
          candidateGlsl: "",
          prompt: currentPrompt,
        });
        if (isStale()) {
          return { ok: false, error: "Superseded by a newer generation request." };
        }
        genState = savedErrState;
        showError(repairErr);
        notifySync();
        return { ok: false, error: repairErr };
      }

      compileShader(record.glsl || DEFAULT_CUSTOM_FRAGMENT_SHADER);
      const hardFailMsg = `Shader failed to compile after 2 repair attempts: ${compilerError}`;
      const savedHardFailState = await saveGenState({
        status: "error",
        requestId: currentRequestId,
        attempt: currentAttempt,
        error: hardFailMsg,
        candidateGlsl: "",
        prompt: currentPrompt,
      });
      if (isStale()) {
        return { ok: false, error: "Superseded by a newer generation request." };
      }
      genState = savedHardFailState;
      showError(hardFailMsg);
      notifySync();
      return { ok: false, error: hardFailMsg };
    }

    try {
      return await runCompileAttempt(
        candidateGlsl,
        promptText,
        requestId,
        attempt,
        refinedPrompt,
      );
    } finally {
      if (requestId && inFlightPromotionRequestId === requestId) {
        inFlightPromotionRequestId = "";
      }
      if (requestId && activeRequestId === requestId) {
        activeRequestId = "";
      }
    }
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
      const rawChipMode = chip?.dataset?.promptMode ?? chip?.getAttribute?.("data-prompt-mode");
      if (
        !isBusy() &&
        typeof rawChipMode === "string" &&
        GENERATION_PROMPT_MODES.includes(
          /** @type {import("./llm/shader-prompt.js").GenerationPromptMode} */ (rawChipMode),
        )
      ) {
        const nextMode = /** @type {import("./llm/shader-prompt.js").GenerationPromptMode} */ (
          rawChipMode
        );
        if (el.promptModeEl && el.promptModeEl.value !== nextMode) {
          el.promptModeEl.value = nextMode;
        }
        if (nextMode !== promptMode) {
          promptMode = nextMode;
          onPromptModeChange?.(promptMode);
        }
      }
      el.promptEl?.focus?.();
    }
  });

  listen(el.promptModeEl, "change", () => {
    promptMode = sanitizeGenerationPromptMode(el.promptModeEl?.value);
    if (el.promptModeEl && el.promptModeEl.value !== promptMode) {
      el.promptModeEl.value = promptMode;
    }
    onPromptModeChange?.(promptMode);
  });

  listen(el.setupLlmBtn, "click", () => {
    if (rateLimitContext) {
      onSetupLlm?.({
        reason: "rate_limit",
        suggestedModel: rateLimitContext.suggestedModel,
      });
      return;
    }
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

    const requestId = `gen-${Date.now()}-${++requestSeq}`;
    const selectedPromptMode = sanitizeGenerationPromptMode(el.promptModeEl?.value ?? promptMode);
    promptMode = selectedPromptMode;
    activeRequestId = requestId;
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
      resp = await requestGenerate({
        requestId,
        prompt: promptText,
        promptMode: selectedPromptMode,
      });
    } catch (err) {
      if (destroyed || activeRequestId !== requestId) return;
      const msg = err && typeof err === "object" && "message" in err
        ? String(err.message)
        : "Background worker communication failed.";
      activeRequestId = "";
      genState = { ...genState, status: "error", error: msg };
      showError(msg);
      notifySync();
      return;
    }

    if (destroyed) return;
    if (promotedRequestId === requestId || inFlightPromotionRequestId === requestId) return;
    if (activeRequestId !== requestId) return;

    if (!resp) {
      activeRequestId = "";
      genState = { ...genState, status: "error", error: unavailableWorkerText };
      showError(unavailableWorkerText);
      notifySync();
      return;
    }

    if (resp.ok && resp.glsl) {
      const refinedPrompt = typeof resp.refinedPrompt === "string" ? resp.refinedPrompt : "";
      await compileAndPromoteCandidate(
        resp.glsl,
        promptText,
        requestId,
        0,
        refinedPrompt,
        selectedPromptMode,
      );
      return;
    }

    if (resp.code === "ABORTED") {
      activeRequestId = "";
      genState = { ...EMPTY_GEN_STATE };
      notifySync();
      return;
    }

    const isRateLimit = resp.code === "RATE_LIMIT" || resp.limitReached === true;
    let errMsg = resp.error || "Failed to generate custom shader.";
    if (isRateLimit) {
      const promptInfo = formatRateLimitPrompt(resp, llmConfig);
      rateLimitContext = {
        provider: promptInfo.provider,
        model: promptInfo.model,
        suggestedModel: promptInfo.suggestedModel,
      };
      errMsg = promptInfo.message;
    } else {
      rateLimitContext = null;
    }
    activeRequestId = "";
    genState = { ...genState, status: "error", error: errMsg };
    showError(errMsg);
    notifySync();
  });

  listen(el.cancelBtn, "click", async () => {
    activeRequestId = "";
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
    if (destroyed) return;
    showError("");
    compileShader("");
    const now = Date.now();
    record = await saveRecord({
      glsl: "",
      previousGlsl: record.glsl || record.previousGlsl,
      prompt: "",
      title: "",
      updatedAt: now,
      status: "empty",
    });
    if (destroyed) return;
    await onShaderActivated({
      prompt: "",
      title: "",
      updatedAt: now,
      glsl: "",
    });
    if (destroyed) return;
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
      if (genState.status === "refining" || genState.status === "generating") {
        if (genState.requestId) activeRequestId = genState.requestId;
      } else if (genState.status === "sleeping") {
        if (
          genState.requestId &&
          (!activeRequestId || !genState.requestId.startsWith(`${activeRequestId}-r`))
        ) {
          activeRequestId = genState.requestId;
        }
      } else if (genState.status === "ready") {
        if (!activeRequestId && genState.requestId) activeRequestId = genState.requestId;
      } else if (genState.status === "idle" && !genState.requestId) {
        activeRequestId = "";
      }
    },
    getLlmConfig: () => llmConfig,
    setLlmConfig: (next) => {
      const prevProvider = llmConfig?.provider;
      const prevModel = llmConfig?.model;
      llmConfig = next ?? { provider: "gemini", endpointUrl: "", model: "", apiKey: "" };
      if (
        rateLimitContext &&
        (llmConfig.provider !== prevProvider || llmConfig.model !== prevModel)
      ) {
        rateLimitContext = null;
      }
    },
    getPromptDraft: () => promptDraft,
    setPromptDraft: (next) => {
      promptDraft = String(next ?? "").slice(0, MAX_CUSTOM_PROMPT_LENGTH);
    },
    getPromptMode: () => promptMode,
    setPromptMode: (next) => {
      promptMode = sanitizeGenerationPromptMode(next);
      if (el.promptModeEl && el.promptModeEl.value !== promptMode) {
        el.promptModeEl.value = promptMode;
      }
    },
    getPromotedRequestId: () => promotedRequestId,
    syncUI,
    compileAndPromoteCandidate,
    destroy,
  };
}
