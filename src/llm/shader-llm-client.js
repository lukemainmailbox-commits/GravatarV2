import {
  buildGenerationMessages,
  buildRefinementMessages,
  buildRepairMessages,
  sanitizePromptDescription,
  sanitizeRefinedPrompt,
} from "./shader-prompt.js";
import { extractGlslFromResponse, validateCustomGlsl } from "../shaders/custom-shader-validator.js";

/**
 * Supported LLM provider identifiers for custom shader generation.
 * @typedef {"gemini" | "openai" | "anthropic" | "custom"} LlmProviderId
 */

/**
 * Default metadata and endpoint settings for a supported LLM provider.
 * @typedef {Object} LlmProviderMeta
 * @property {LlmProviderId} id - Provider key.
 * @property {string} label - Display label shown in settings UI.
 * @property {string} defaultEndpoint - Default API base URL.
 * @property {string} defaultModel - Default model identifier.
 * @property {boolean} requiresApiKey - Whether requests require an API key.
 * @property {readonly string[]} setupSteps - Ordered onboarding steps shown in setup UI.
 * @property {string} keyUrl - Official API key portal or model library URL.
 * @property {string} keyLinkLabel - Link text for {@link keyUrl}.
 * @property {string} hint - Concise provider-specific tip or disclosure.
 * @property {string} [hintUrl] - Optional secondary documentation or rate-limit URL.
 * @property {string} [hintLinkLabel] - Optional link text for {@link hintUrl}.
 */

/**
 * Normalized LLM configuration with provider defaults applied.
 * @typedef {Object} SanitizedLlmConfig
 * @property {LlmProviderId} provider - Resolved provider identifier.
 * @property {string} endpointUrl - Trimmed endpoint URL capped to 500 characters.
 * @property {string} model - Resolved model identifier.
 * @property {string} apiKey - Trimmed API key capped to 512 characters.
 */

/**
 * Optional generation parameters passed to {@link buildProviderRequest}.
 * @typedef {Object} ProviderRequestOptions
 * @property {number} [temperature=0.35] - Sampling temperature.
 * @property {number} [maxTokens=4096] - Maximum output token budget.
 * @property {"LOW" | "MEDIUM" | "HIGH"} [thinkingLevel] - Optional Gemini reasoning level.
 */

/**
 * Compiler or validator failure context forwarded during a repair request.
 * @typedef {Object} ShaderRepairContext
 * @property {string} brokenGlsl - Previously generated GLSL source to repair.
 * @property {string} compilerError - Validation or WebGL2 compiler error message.
 * @property {number} [attempt=1] - 1-based repair attempt counter.
 */

/**
 * Parameters for {@link refineShaderPrompt}.
 * @typedef {Object} RefineShaderPromptParams
 * @property {unknown} config - Raw or sanitized LLM provider configuration.
 * @property {string} prompt - User avatar description to refine.
 * @property {AbortSignal | null} [signal=null] - Optional cancellation signal.
 * @property {typeof fetch} [fetchFn=globalThis.fetch] - Fetch implementation override for testing.
 * @property {number} [timeoutMs=45000] - Request timeout in milliseconds.
 */

/**
 * Result returned by {@link refineShaderPrompt}.
 * @typedef {
 *   | { ok: true, refinedPrompt: string, rawText: string }
 *   | { ok: false, code: string, error: string }
 * } RefineShaderPromptResult
 */

/**
 * Parameters for {@link generateShader}.
 * @typedef {Object} GenerateShaderParams
 * @property {unknown} config - Raw or sanitized LLM provider configuration.
 * @property {string} prompt - User avatar description.
 * @property {ShaderRepairContext | null} [repairContext=null] - Optional error context for repair mode.
 * @property {string} [refinedPrompt=""] - Optional pre-refined brief forwarded into repair mode.
 * @property {boolean} [skipRefinement=false] - Skip Stage 1 prompt refinement when true.
 * @property {((stage: "refining" | "generating") => void) | null} [onStageChange=null] - Optional stage transition callback.
 * @property {AbortSignal | null} [signal=null] - Optional cancellation signal.
 * @property {typeof fetch} [fetchFn=globalThis.fetch] - Fetch implementation override for testing.
 * @property {number} [timeoutMs=45000] - Request timeout in milliseconds.
 */

/**
 * Result returned by {@link generateShader}.
 * @typedef {
 *   | { ok: true, glsl: string, rawText: string, refinedPrompt: string }
 *   | { ok: false, code: string, error: string, rawGlsl?: string, refinedPrompt?: string }
 * } GenerateShaderResult
 */

/**
 * Parameters for {@link testLlmConnection}.
 * @typedef {Object} TestLlmConnectionParams
 * @property {unknown} config - Raw or sanitized LLM provider configuration.
 * @property {AbortSignal | null} [signal=null] - Optional cancellation signal.
 * @property {typeof fetch} [fetchFn=globalThis.fetch] - Fetch implementation override for testing.
 * @property {number} [timeoutMs=15000] - Request timeout in milliseconds.
 */

/**
 * Result returned by {@link testLlmConnection}.
 * @typedef {{ ok: true, message: string } | { ok: false, code: string, error: string }} TestLlmConnectionResult
 */

/**
 * Registry of supported LLM providers and their default endpoints/models.
 * @type {Readonly<Record<LlmProviderId, Readonly<LlmProviderMeta>>>}
 */
export const LLM_PROVIDERS = Object.freeze({
  gemini: Object.freeze({
    id: "gemini",
    label: "Google Gemini API (Recommended — Free Tier)",
    defaultEndpoint: "https://generativelanguage.googleapis.com/v1beta",
    defaultModel: "gemini-4-hydrogen",
    requiresApiKey: true,
    setupSteps: Object.freeze([
      "Create a free API key in Google AI Studio (no credit card required).",
      "Paste your API key in the field below.",
      "Click Test Connection (or Save & Grant Host Access in the extension).",
    ]),
    keyUrl: "https://aistudio.google.com/app/apikey",
    keyLinkLabel: "Get a free Gemini API key (Google AI Studio)",
    hint:
      "Free Tier prompts/outputs may be used by Google to improve its products and have rate limits. Alternate free models: gemini-3.8-flash or gemini-3.5-flash-lite.",
    hintUrl: "https://aistudio.google.com/rate-limit",
    hintLinkLabel: "View Gemini rate limits",
  }),
  openai: Object.freeze({
    id: "openai",
    label: "OpenAI",
    defaultEndpoint: "https://api.openai.com/v1",
    defaultModel: "gpt-6-luna",
    requiresApiKey: true,
    setupSteps: Object.freeze([
      "Create an API key in the OpenAI dashboard.",
      "Paste your API key below.",
      "Click Test Connection (or Save & Grant Host Access in the extension).",
    ]),
    keyUrl: "https://platform.openai.com/api-keys",
    keyLinkLabel: "OpenAI API Keys",
    hint: "Requires a paid OpenAI API key. Reasoning models omit custom temperature automatically.",
  }),
  anthropic: Object.freeze({
    id: "anthropic",
    label: "Anthropic Claude",
    defaultEndpoint: "https://api.anthropic.com/v1/messages",
    defaultModel: "claude-sonnet-5-6",
    requiresApiKey: true,
    setupSteps: Object.freeze([
      "Create an API key in the Anthropic Console.",
      "Paste your API key below.",
      "Click Test Connection (or Save & Grant Host Access in the extension).",
    ]),
    keyUrl: "https://console.anthropic.com/settings/keys",
    keyLinkLabel: "Anthropic Console API Keys",
    hint: "Requires a paid Anthropic API key. Uses direct browser access header.",
  }),
  custom: Object.freeze({
    id: "custom",
    label: "OpenAI-Compatible / Ollama / Proxy",
    defaultEndpoint: "http://localhost:11434/v1",
    defaultModel: "qwen2.5-coder",
    requiresApiKey: false,
    setupSteps: Object.freeze([
      "Install Ollama and pull the default coding model: ollama pull qwen2.5-coder",
      "Allow browser CORS by setting OLLAMA_ORIGINS to your page or extension origin.",
      "Leave API Key blank for local Ollama, then click Test Connection.",
    ]),
    keyUrl: "https://ollama.com/library/qwen2.5-coder",
    keyLinkLabel: "Ollama qwen2.5-coder library",
    hint:
      "Works with local Ollama (http://localhost:11434/v1) or any HTTPS OpenAI-compatible proxy.",
  }),
});

const LEGACY_MODEL_MIGRATIONS = Object.freeze({
  gemini: Object.freeze({
    "gemini-2.5-flash": "gemini-4-hydrogen",
    "gemini-2.0-flash": "gemini-4-hydrogen",
    "gemini-1.5-flash": "gemini-4-hydrogen",
    "gemini-1.5-pro": "gemini-4-hydrogen",
  }),
  openai: Object.freeze({
    "gpt-4o-mini": "gpt-6-luna",
  }),
  anthropic: Object.freeze({
    "claude-3-5-sonnet-latest": "claude-sonnet-5-6",
    "claude-3-5-sonnet-20241022": "claude-sonnet-5-6",
    "claude-3-5-sonnet-20240620": "claude-sonnet-5-6",
  }),
});

function supportsGeminiThinkingLevel(model) {
  return /^gemini-(?:3|4|helium)/i.test(model);
}

function isOpenAiReasoningModel(model) {
  return /^(?:o[134]|gpt-5|gpt-6)/i.test(model);
}

/**
 * @param {string} code
 * @param {string} message
 * @returns {Error & { code: string }}
 */
function makeClientError(code, message) {
  const err = /** @type {Error & { code: string }} */ (new Error(message));
  err.code = code;
  return err;
}

/**
 * Normalizes an LLM configuration with provider defaults when fields are omitted.
 *
 * @param {unknown} raw
 * @returns {SanitizedLlmConfig}
 */
export function sanitizeLlmConfig(raw) {
  const src = raw && typeof raw === "object" ? /** @type {Record<string, any>} */ (raw) : {};
  const provider = Object.hasOwn(LLM_PROVIDERS, src.provider)
    ? /** @type {"gemini" | "openai" | "anthropic" | "custom"} */ (src.provider)
    : "gemini";
  const meta = LLM_PROVIDERS[provider];
  const endpointUrl = typeof src.endpointUrl === "string" && src.endpointUrl.trim()
    ? src.endpointUrl.trim().slice(0, 500)
    : meta.defaultEndpoint;
  const rawModel = typeof src.model === "string" ? src.model.trim().slice(0, 120) : "";
  const normalizedModel = provider === "gemini" ? rawModel.replace(/^models\//i, "") : rawModel;
  const migrations = /** @type {Record<string, Record<string, string>>} */ (
    LEGACY_MODEL_MIGRATIONS
  )[provider];
  const migrated = migrations && Object.hasOwn(migrations, normalizedModel)
    ? migrations[normalizedModel]
    : normalizedModel;
  const model = migrated || meta.defaultModel;
  const apiKey = typeof src.apiKey === "string" ? src.apiKey.trim().slice(0, 512) : "";
  return { provider, endpointUrl, model, apiKey };
}

/**
 * Validates and resolves the target endpoint URL for an LLM provider.
 * Allows HTTPS URLs or HTTP strictly on `localhost` / `127.0.0.1`.
 *
 * @param {SanitizedLlmConfig} config
 * @returns {string}
 */
export function resolveLlmEndpoint(config) {
  let parsed;
  try {
    parsed = new URL(config.endpointUrl);
  } catch {
    throw makeClientError("CONFIG_ERROR", "Invalid LLM endpoint URL.");
  }
  const isLocalHttp = parsed.protocol === "http:" &&
    (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
  if (parsed.protocol !== "https:" && !isLocalHttp) {
    throw makeClientError(
      "CONFIG_ERROR",
      "LLM endpoint must use https:// (or http://localhost / http://127.0.0.1).",
    );
  }
  return parsed.toString();
}

/**
 * Builds the `fetch(url, init)` request tuple for the configured provider.
 *
 * @param {unknown} rawConfig
 * @param {{ system: string, user: string }} messages
 * @param {ProviderRequestOptions} [opts={}]
 * @returns {{ url: string, init: RequestInit }}
 */
export function buildProviderRequest(rawConfig, messages, opts = {}) {
  const config = sanitizeLlmConfig(rawConfig);
  const meta = LLM_PROVIDERS[config.provider];
  const baseUrl = resolveLlmEndpoint(config);

  if (meta.requiresApiKey && !config.apiKey) {
    throw makeClientError(
      "CONFIG_ERROR",
      `${meta.label} requires an API key. Add one in LLM Setup.`,
    );
  }

  const temperature = opts.temperature ?? 0.35;
  const maxTokens = opts.maxTokens ?? 4096;

  if (config.provider === "gemini") {
    const cleanModel = config.model.replace(/^models\//i, "") || meta.defaultModel;
    const cleanBase = baseUrl.replace(/\/+$/, "");
    const url = cleanBase.endsWith(":generateContent")
      ? cleanBase
      : `${cleanBase}/models/${encodeURIComponent(cleanModel)}:generateContent`;
    /** @type {Record<string, any>} */
    const generationConfig = {
      temperature,
      maxOutputTokens: maxTokens,
    };
    if (opts.thinkingLevel && supportsGeminiThinkingLevel(cleanModel)) {
      generationConfig.thinkingConfig = { thinkingLevel: opts.thinkingLevel };
    }
    return {
      url,
      init: {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": config.apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: messages.system }] },
          contents: [{ role: "user", parts: [{ text: messages.user }] }],
          generationConfig,
        }),
      },
    };
  }

  if (config.provider === "anthropic") {
    return {
      url: baseUrl,
      init: {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": config.apiKey,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: JSON.stringify({
          model: config.model,
          system: messages.system,
          messages: [{ role: "user", content: messages.user }],
          max_tokens: maxTokens,
          temperature,
        }),
      },
    };
  }

  // OpenAI & OpenAI-compatible (Ollama, LM Studio, OpenRouter, custom proxy)
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const url = /\/v\d+$/.test(cleanBase) ? `${cleanBase}/chat/completions` : cleanBase;
  /** @type {Record<string, string>} */
  const headers = { "Content-Type": "application/json" };
  if (config.apiKey) {
    headers.Authorization = `Bearer ${config.apiKey}`;
  }
  /** @type {Record<string, any>} */
  const payload = {
    model: config.model,
    messages: [
      { role: "system", content: messages.system },
      { role: "user", content: messages.user },
    ],
  };
  if (config.provider === "openai") {
    payload.max_completion_tokens = maxTokens;
    if (!isOpenAiReasoningModel(config.model)) {
      payload.temperature = temperature;
    }
  } else {
    payload.temperature = temperature;
    payload.max_tokens = maxTokens;
  }
  return {
    url,
    init: {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    },
  };
}

/**
 * Extracts assistant text output from a provider JSON response payload.
 *
 * @param {LlmProviderId} provider
 * @param {any} data
 * @returns {string}
 */
export function extractTextFromProviderResponse(provider, data) {
  if (!data || typeof data !== "object") return "";

  if (provider === "gemini") {
    const parts = data?.candidates?.[0]?.content?.parts;
    if (Array.isArray(parts)) {
      return parts
        .filter((p) => p && p.thought !== true && typeof p.text === "string")
        .map((p) => p.text)
        .join("\n")
        .trim();
    }
    return "";
  }

  if (provider === "anthropic") {
    const content = data?.content;
    if (Array.isArray(content)) {
      return content
        .filter((b) => b && (b.type === "text" || typeof b.text === "string"))
        .map((b) => String(b.text ?? ""))
        .join("\n")
        .trim();
    }
    return "";
  }

  const msgContent = data?.choices?.[0]?.message?.content;
  if (typeof msgContent === "string") {
    return msgContent.trim();
  }
  if (Array.isArray(msgContent)) {
    return msgContent
      .map((p) => (typeof p === "string" ? p : typeof p?.text === "string" ? p.text : ""))
      .join("\n")
      .trim();
  }

  if (provider === "custom") {
    if (typeof data?.message?.content === "string") return data.message.content.trim();
    if (typeof data?.response === "string") return data.response.trim();
  }
  return "";
}

async function executeLlmRequest({
  config,
  messages,
  signal,
  fetchFn,
  timeoutMs,
  maxTokens,
  temperature = undefined,
  thinkingLevel = undefined,
}) {
  if (typeof fetchFn !== "function") {
    return { ok: false, code: "NETWORK", error: "fetch API is unavailable." };
  }

  const cleanConfig = sanitizeLlmConfig(config);
  let req;
  try {
    req = buildProviderRequest(cleanConfig, messages, { maxTokens, temperature, thinkingLevel });
  } catch (err) {
    const code = err && typeof err === "object" && "code" in err
      ? String(err.code)
      : "CONFIG_ERROR";
    const msg = err && typeof err === "object" && "message" in err
      ? String(err.message)
      : "Invalid LLM config.";
    return { ok: false, code, error: msg };
  }

  const controller = new AbortController();
  let timedOut = false;
  let externalAborted = Boolean(signal?.aborted);
  const onExternalAbort = () => {
    externalAborted = true;
    controller.abort();
  };

  if (signal) {
    if (signal.aborted) {
      return { ok: false, code: "ABORTED", error: "Generation cancelled." };
    }
    if (typeof signal.addEventListener === "function") {
      signal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  const timerId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, Math.max(1000, timeoutMs));

  try {
    const res = await fetchFn(req.url, {
      ...req.init,
      signal: controller.signal,
    });

    const rawBody = await res.text();
    let data = null;
    if (rawBody) {
      try {
        data = JSON.parse(rawBody);
      } catch {
        data = null;
      }
    }

    if (!res.ok) {
      const apiMsg = data?.error?.message ||
        (typeof data?.error === "string" ? data.error : "") ||
        data?.message ||
        res.statusText ||
        `HTTP ${res.status}`;
      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          code: "AUTH",
          error: `Authentication failed (${res.status}): ${apiMsg}`,
        };
      }
      if (res.status === 429) {
        return { ok: false, code: "RATE_LIMIT", error: `Rate limit exceeded (429): ${apiMsg}` };
      }
      return { ok: false, code: "HTTP_ERROR", error: `Provider error (${res.status}): ${apiMsg}` };
    }

    if (!data || typeof data !== "object") {
      return { ok: false, code: "INVALID_RESPONSE", error: "Provider returned malformed JSON." };
    }

    const rawText = extractTextFromProviderResponse(cleanConfig.provider, data);
    if (!rawText) {
      if (
        cleanConfig.provider === "gemini" &&
        data?.candidates?.[0]?.finishReason === "MAX_TOKENS"
      ) {
        return {
          ok: false,
          code: "EMPTY_RESPONSE",
          error:
            "Gemini reached its output/thinking token limit before returning text. Try a shorter prompt or another model.",
        };
      }
      return { ok: false, code: "EMPTY_RESPONSE", error: "Provider returned an empty response." };
    }

    return { ok: true, rawText };
  } catch (err) {
    if (externalAborted || (signal?.aborted && !timedOut)) {
      return { ok: false, code: "ABORTED", error: "Generation cancelled." };
    }
    if (
      timedOut || (err && typeof err === "object" && "name" in err && err.name === "AbortError")
    ) {
      return { ok: false, code: "TIMEOUT", error: "LLM request timed out. Please try again." };
    }
    const msg = err && typeof err === "object" && "message" in err
      ? String(err.message)
      : "Network error.";
    return { ok: false, code: "NETWORK", error: `Network request failed: ${msg}` };
  } finally {
    clearTimeout(timerId);
    if (signal && typeof signal.removeEventListener === "function") {
      signal.removeEventListener("abort", onExternalAbort);
    }
  }
}

/**
 * Refines a user avatar description into a plain-text, GLSL-achievable art-direction brief.
 *
 * @param {RefineShaderPromptParams} params
 * @returns {Promise<RefineShaderPromptResult>}
 */
export async function refineShaderPrompt({
  config,
  prompt,
  signal = null,
  fetchFn = globalThis.fetch,
  timeoutMs = 45000,
}) {
  const safePrompt = sanitizePromptDescription(prompt);
  if (!safePrompt) {
    return {
      ok: false,
      code: "CONFIG_ERROR",
      error: "Please enter a description for your avatar.",
    };
  }

  const isGemini = sanitizeLlmConfig(config).provider === "gemini";
  const response = await executeLlmRequest({
    config,
    messages: buildRefinementMessages(safePrompt),
    signal,
    fetchFn,
    timeoutMs,
    maxTokens: isGemini ? 2048 : 1024,
    temperature: 0.65,
    thinkingLevel: isGemini ? "LOW" : undefined,
  });

  if (!response.ok) {
    return response;
  }

  const refinedPrompt = sanitizeRefinedPrompt(response.rawText);
  if (!refinedPrompt) {
    return {
      ok: false,
      code: "INVALID_REFINED_PROMPT",
      error: "Refined prompt was empty or contained raw GLSL.",
    };
  }

  return { ok: true, refinedPrompt, rawText: response.rawText };
}

/**
 * Generates (or repairs) a WebGL2 GLSL ES 3.00 avatar shader via the configured LLM.
 *
 * @param {GenerateShaderParams} params
 * @returns {Promise<GenerateShaderResult>}
 */
export async function generateShader({
  config,
  prompt,
  repairContext = null,
  refinedPrompt = "",
  skipRefinement = false,
  onStageChange = null,
  signal = null,
  fetchFn = globalThis.fetch,
  timeoutMs = 45000,
}) {
  const safePrompt = sanitizePromptDescription(prompt);
  if (!safePrompt && !repairContext) {
    return {
      ok: false,
      code: "CONFIG_ERROR",
      error: "Please enter a description for your avatar.",
    };
  }

  let effectiveRefinedPrompt = sanitizeRefinedPrompt(refinedPrompt);

  if (!repairContext && !skipRefinement) {
    onStageChange?.("refining");
    const refineRes = await refineShaderPrompt({
      config,
      prompt: safePrompt,
      signal,
      fetchFn,
      timeoutMs,
    });

    if (signal?.aborted) {
      return { ok: false, code: "ABORTED", error: "Generation cancelled." };
    }

    if (refineRes.ok) {
      effectiveRefinedPrompt = refineRes.refinedPrompt;
    } else if (refineRes.code === "EMPTY_RESPONSE" || refineRes.code === "INVALID_REFINED_PROMPT") {
      // Soft Stage 1 content failures fall back to Stage 2 with only the sanitized user prompt.
      effectiveRefinedPrompt = "";
    } else {
      return refineRes;
    }
  }

  if (!repairContext) {
    onStageChange?.("generating");
  }

  const messages = repairContext
    ? buildRepairMessages({
      description: safePrompt || "Audio-reactive avatar",
      brokenGlsl: repairContext.brokenGlsl,
      compilerError: repairContext.compilerError,
      attempt: repairContext.attempt ?? 1,
      refinedDescription: effectiveRefinedPrompt,
    })
    : buildGenerationMessages(safePrompt, effectiveRefinedPrompt);

  const isGemini = sanitizeLlmConfig(config).provider === "gemini";
  const response = await executeLlmRequest({
    config,
    messages,
    signal,
    fetchFn,
    timeoutMs,
    maxTokens: 8192,
    thinkingLevel: isGemini ? "MEDIUM" : undefined,
  });

  if (!response.ok) {
    return response;
  }

  const check = validateCustomGlsl(response.rawText);
  if (!check.ok) {
    return {
      ok: false,
      code: "INVALID_GLSL",
      error: check.error,
      rawGlsl: extractGlslFromResponse(response.rawText),
      refinedPrompt: effectiveRefinedPrompt,
    };
  }

  return {
    ok: true,
    glsl: check.glsl,
    rawText: response.rawText,
    refinedPrompt: effectiveRefinedPrompt,
  };
}

/**
 * Runs a lightweight connectivity and authentication check against the configured LLM endpoint.
 *
 * @param {TestLlmConnectionParams} params
 * @returns {Promise<TestLlmConnectionResult>}
 */
export async function testLlmConnection({
  config,
  signal = null,
  fetchFn = globalThis.fetch,
  timeoutMs = 15000,
}) {
  const isGemini = sanitizeLlmConfig(config).provider === "gemini";
  const res = await executeLlmRequest({
    config,
    messages: {
      system: "Reply with OK.",
      user: "OK",
    },
    signal,
    fetchFn,
    timeoutMs,
    maxTokens: 256,
    thinkingLevel: isGemini ? "LOW" : undefined,
  });
  if (!res.ok) {
    return res;
  }
  return { ok: true, message: "Connection verified." };
}
