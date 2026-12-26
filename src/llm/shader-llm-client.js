import {
  buildGenerationMessages,
  buildRefinementMessages,
  buildRepairMessages,
  DEFAULT_GENERATION_PROMPT_MODE,
  sanitizeGenerationPromptMode,
  sanitizePromptDescription,
  sanitizeRefinedPrompt,
} from "./shader-prompt.js";
import { extractGlslFromResponse, validateCustomGlsl } from "../shaders/custom-shader-validator.js";

/**
 * Supported LLM provider identifiers for custom shader generation.
 * @typedef {"gemini" | "openai" | "anthropic" | "custom"} LlmProviderId
 */

/**
 * Cost and retry-friendliness tier for curated model presets.
 * @typedef {"free" | "local" | "low-cost" | "balanced" | "flagship"} LlmModelTier
 */

/**
 * Curated model preset option shown in endpoint-specific dropdowns.
 * @typedef {Object} LlmModelOption
 * @property {string} id - Provider model identifier.
 * @property {string} label - User-facing option label.
 * @property {LlmModelTier} tier - Relative cost and retry-friendliness tier.
 */

/**
 * Per-model in-memory request tracking record for the current session.
 * @typedef {Object} LlmModelSessionUsage
 * @property {LlmProviderId} provider - Provider identifier.
 * @property {string} model - Normalized model identifier.
 * @property {number} requests - Total HTTP attempts recorded this session.
 * @property {number} succeeded - Count of successful HTTP attempts.
 * @property {number} rateLimited - Count of canonical rate/quota/overload responses.
 * @property {"ok" | "rate_limited" | "error"} lastStatus - Outcome of the most recent attempt.
 * @property {string | null} lastLimitReason - Most recent canonical limit message, if any.
 * @property {number | null} retryAfterSeconds - Parsed Retry-After delay in seconds, if any.
 * @property {number} lastRequestAt - Epoch timestamp (ms) of the most recent attempt.
 */

/**
 * Aggregate in-memory LLM usage snapshot for the current session.
 * @typedef {Object} LlmSessionUsageSnapshot
 * @property {number} totalRequests - Sum of HTTP attempts across all models.
 * @property {LlmModelSessionUsage[]} byModel - Per-model usage entries.
 * @property {{ provider: LlmProviderId, model: string, reason: string, retryAfterSeconds: number | null, at: number } | null} lastRateLimited - Most recent canonical limit event, if any.
 */

/**
 * In-memory session usage tracker handle.
 * @typedef {Object} LlmSessionUsageTracker
 * @property {(entry: { provider: LlmProviderId, model: string, status: "ok" | "rate_limited" | "error", reason?: string | null, retryAfterSeconds?: number | null }) => LlmSessionUsageSnapshot} record - Records one HTTP attempt.
 * @property {() => LlmSessionUsageSnapshot} getSnapshot - Returns a cloned usage snapshot.
 * @property {() => void} reset - Clears all tracked usage entries.
 */

/**
 * Options for {@link createLlmRequestPacer}.
 * @typedef {Object} LlmRequestPacerOptions
 * @property {number} [minPauseMs=1500] - Minimum pause in ms between a received response and the next request.
 * @property {() => number} [nowFn=Date.now] - Clock function override for testing.
 * @property {(ms: number, signal?: AbortSignal | null) => Promise<void>} [sleepFn] - Sleep function override for testing.
 */

/**
 * Inter-request pacing handle enforcing a minimum cooldown after each response.
 * @typedef {Object} LlmRequestPacer
 * @property {(signal?: AbortSignal | null, onWaitStart?: ((remainingMs: number) => void) | null) => Promise<boolean>} waitBeforeRequest - Waits until the cooldown elapses; returns false if aborted.
 * @property {() => void} markResponseReceived - Records the timestamp when a response finishes arriving.
 * @property {() => void} reset - Clears the stored last-response timestamp.
 */

/**
 * Default metadata and endpoint settings for a supported LLM provider.
 * @typedef {Object} LlmProviderMeta
 * @property {LlmProviderId} id - Provider key.
 * @property {string} label - Display label shown in settings UI.
 * @property {string} defaultEndpoint - Default API base URL.
 * @property {string} defaultModel - Default model identifier.
 * @property {readonly Readonly<LlmModelOption>[]} models - Curated endpoint model presets.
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
 * @property {import("./shader-prompt.js").GenerationPromptMode} [promptMode] - Prompt mode (`"character"` or `"scene"`) applied to Stage 1 refinement.
 * @property {((stage: "refining" | "sleeping" | "generating" | "repairing") => void) | null} [onStageChange=null] - Optional stage transition callback.
 * @property {AbortSignal | null} [signal=null] - Optional cancellation signal.
 * @property {typeof fetch} [fetchFn=globalThis.fetch] - Fetch implementation override for testing.
 * @property {number} [timeoutMs=45000] - Request timeout in milliseconds.
 * @property {LlmSessionUsageTracker} [usageTracker] - Optional usage tracker override.
 * @property {LlmRequestPacer} [requestPacer] - Optional inter-request pacer override.
 */

/**
 * Result returned by {@link refineShaderPrompt}.
 * @typedef {
 *   | { ok: true, refinedPrompt: string, rawText: string }
 *   | { ok: false, code: string, error: string, limitReached?: boolean, retryAfterSeconds?: number | null, provider?: LlmProviderId, model?: string }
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
 * @property {import("./shader-prompt.js").GenerationPromptMode} [promptMode] - Prompt mode (`"character"` or `"scene"`) applied to Stage 1 refinement, Stage 2 generation, and Stage 3 repair.
 * @property {((stage: "refining" | "sleeping" | "generating" | "repairing") => void) | null} [onStageChange=null] - Optional stage transition callback.
 * @property {AbortSignal | null} [signal=null] - Optional cancellation signal.
 * @property {typeof fetch} [fetchFn=globalThis.fetch] - Fetch implementation override for testing.
 * @property {number} [timeoutMs=45000] - Request timeout in milliseconds.
 * @property {LlmSessionUsageTracker} [usageTracker] - Optional usage tracker override.
 * @property {LlmRequestPacer} [requestPacer] - Optional inter-request pacer override.
 */

/**
 * Result returned by {@link generateShader}.
 * @typedef {
 *   | { ok: true, glsl: string, rawText: string, refinedPrompt: string }
 *   | { ok: false, code: string, error: string, rawGlsl?: string, refinedPrompt?: string, limitReached?: boolean, retryAfterSeconds?: number | null, provider?: LlmProviderId, model?: string }
 * } GenerateShaderResult
 */

/**
 * Parameters for {@link testLlmConnection}.
 * @typedef {Object} TestLlmConnectionParams
 * @property {unknown} config - Raw or sanitized LLM provider configuration.
 * @property {AbortSignal | null} [signal=null] - Optional cancellation signal.
 * @property {typeof fetch} [fetchFn=globalThis.fetch] - Fetch implementation override for testing.
 * @property {number} [timeoutMs=15000] - Request timeout in milliseconds.
 * @property {LlmSessionUsageTracker} [usageTracker] - Optional usage tracker override.
 * @property {LlmRequestPacer} [requestPacer] - Optional inter-request pacer override.
 */

/**
 * Result returned by {@link testLlmConnection}.
 * @typedef {
 *   | { ok: true, message: string }
 *   | { ok: false, code: string, error: string, limitReached?: boolean, retryAfterSeconds?: number | null, provider?: LlmProviderId, model?: string }
 * } TestLlmConnectionResult
 */

/**
 * Sentinel `<option>` value revealing the manual custom model input.
 * @type {string}
 */
export const CUSTOM_MODEL_OPTION_VALUE = "__custom__";

/**
 * Minimum cooldown (ms) between receiving an LLM response and sending the next request.
 * @type {number}
 */
export const MIN_LLM_REQUEST_PAUSE_MS = 1500;

/**
 * Registry of supported LLM providers and their default endpoints/models.
 * @type {Readonly<Record<LlmProviderId, Readonly<LlmProviderMeta>>>}
 */
export const LLM_PROVIDERS = Object.freeze({
  gemini: Object.freeze({
    id: "gemini",
    label: "Google Gemini API (Recommended — Free Tier)",
    defaultEndpoint: "https://generativelanguage.googleapis.com/v1beta",
    defaultModel: "gemini-3.5-flash-lite",
    models: Object.freeze([
      Object.freeze({
        id: "gemini-3.5-flash-lite",
        label: "gemini-3.5-flash-lite (Default — Ultra-Fast Lite, Free Tier, High Quota)",
        tier: "free",
      }),
      Object.freeze({
        id: "gemini-3.8-flash",
        label: "gemini-3.8-flash (Fast Coding — Free Tier)",
        tier: "free",
      }),
      Object.freeze({
        id: "gemini-4-hydrogen",
        label: "gemini-4-hydrogen (Higher Demand — Free Tier, Lower Quota)",
        tier: "free",
      }),
      Object.freeze({
        id: "gemini-4-neon",
        label: "gemini-4-neon (High Intelligence)",
        tier: "balanced",
      }),
      Object.freeze({
        id: "gemini-4-carbon",
        label: "gemini-4-carbon (Frontier Coding & Reasoning)",
        tier: "flagship",
      }),
    ]),
    requiresApiKey: true,
    setupSteps: Object.freeze([
      "Create a free API key in Google AI Studio (no credit card required).",
      "Paste your API key in the field below.",
      "Click Test Connection (or Save & Grant Host Access in the extension).",
    ]),
    keyUrl: "https://aistudio.google.com/app/apikey",
    keyLinkLabel: "Get a free Gemini API key (Google AI Studio)",
    hint:
      "Free Tier prompts/outputs may be used by Google to improve its products and have rate limits. Alternate free models: gemini-3.8-flash or gemini-4-hydrogen.",
    hintUrl: "https://aistudio.google.com/rate-limit",
    hintLinkLabel: "View Gemini rate limits",
  }),
  openai: Object.freeze({
    id: "openai",
    label: "OpenAI",
    defaultEndpoint: "https://api.openai.com/v1",
    defaultModel: "gpt-6-luna",
    models: Object.freeze([
      Object.freeze({
        id: "gpt-6-luna",
        label: "gpt-6-luna (Default — Low-Cost, Retry-Friendly)",
        tier: "low-cost",
      }),
      Object.freeze({
        id: "gpt-5-nano",
        label: "gpt-5-nano (Ultra-Low-Cost Fallback)",
        tier: "low-cost",
      }),
      Object.freeze({
        id: "gpt-5-mini",
        label: "gpt-5-mini (Low-Cost Balanced Coding)",
        tier: "low-cost",
      }),
      Object.freeze({
        id: "gpt-6-sol",
        label: "gpt-6-sol (Balanced Coding Workhorse)",
        tier: "balanced",
      }),
      Object.freeze({
        id: "gpt-6-astra",
        label: "gpt-6-astra (Flagship Reasoning & Coding)",
        tier: "flagship",
      }),
    ]),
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
    defaultModel: "claude-haiku-5-5",
    models: Object.freeze([
      Object.freeze({
        id: "claude-haiku-5-5",
        label: "claude-haiku-5-5 (Default — Fast, Low-Cost, Retry-Friendly)",
        tier: "low-cost",
      }),
      Object.freeze({
        id: "claude-sonnet-5-6",
        label: "claude-sonnet-5-6 (Balanced Speed & Coding)",
        tier: "balanced",
      }),
      Object.freeze({
        id: "claude-opus-5-6",
        label: "claude-opus-5-6 (Heavy Coding & Reasoning)",
        tier: "flagship",
      }),
    ]),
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
    models: Object.freeze([
      Object.freeze({
        id: "qwen2.5-coder",
        label: "qwen2.5-coder (Default — Free Local Coding, 8–16 GB RAM)",
        tier: "local",
      }),
      Object.freeze({
        id: "qwen2.5-coder:14b",
        label: "qwen2.5-coder:14b (Stronger Local Coding, 16–24 GB RAM)",
        tier: "local",
      }),
      Object.freeze({
        id: "qwen3-coder:30b",
        label: "qwen3-coder:30b (Frontier Local Coding, 24–32 GB+ RAM)",
        tier: "local",
      }),
      Object.freeze({
        id: "deepseek-r1:8b",
        label: "deepseek-r1:8b (Local Reasoning & Debugging)",
        tier: "local",
      }),
      Object.freeze({
        id: "llama3.1",
        label: "llama3.1 (General-Purpose Local Fallback)",
        tier: "local",
      }),
    ]),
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

/** @type {readonly Readonly<LlmModelOption>[]} */
const OPENROUTER_MODELS = Object.freeze([
  Object.freeze({
    id: "google/gemini-3.5-flash-lite",
    label: "google/gemini-3.5-flash-lite (Default — Ultra-Fast Lite, Retry-Friendly)",
    tier: "low-cost",
  }),
  Object.freeze({
    id: "openai/gpt-6-luna",
    label: "openai/gpt-6-luna (OpenAI — Low-Cost, Retry-Friendly)",
    tier: "low-cost",
  }),
  Object.freeze({
    id: "anthropic/claude-haiku-5-5",
    label: "anthropic/claude-haiku-5-5 (Claude — Low-Cost & Fast)",
    tier: "low-cost",
  }),
  Object.freeze({
    id: "qwen/qwen3-coder",
    label: "qwen/qwen3-coder (Open-Weight Coding — Low-Cost)",
    tier: "low-cost",
  }),
  Object.freeze({
    id: "google/gemini-4-hydrogen",
    label: "google/gemini-4-hydrogen (Gemini — Balanced / Higher Demand)",
    tier: "balanced",
  }),
  Object.freeze({
    id: "anthropic/claude-sonnet-5-6",
    label: "anthropic/claude-sonnet-5-6 (Claude — Balanced Coding)",
    tier: "balanced",
  }),
  Object.freeze({
    id: "openai/gpt-6-sol",
    label: "openai/gpt-6-sol (OpenAI — Balanced Coding)",
    tier: "balanced",
  }),
]);

/** @type {Readonly<Record<LlmModelTier, number>>} */
const MODEL_TIER_RANK = Object.freeze({
  free: 0,
  local: 1,
  "low-cost": 2,
  balanced: 3,
  flagship: 4,
});

function isOpenRouterEndpoint(endpointUrl) {
  if (typeof endpointUrl !== "string" || !endpointUrl.trim()) return false;
  try {
    const hostname = new URL(endpointUrl.trim()).hostname.toLowerCase();
    return hostname === "openrouter.ai" || hostname.endsWith(".openrouter.ai");
  } catch {
    return false;
  }
}

/**
 * Returns the curated tiered model presets for a provider and endpoint URL.
 *
 * @param {string} providerId
 * @param {string} [endpointUrl=""]
 * @returns {readonly Readonly<LlmModelOption>[]}
 */
export function getModelOptionsForEndpoint(providerId, endpointUrl = "") {
  const safeId = Object.hasOwn(LLM_PROVIDERS, providerId)
    ? /** @type {LlmProviderId} */ (providerId)
    : "gemini";
  if (safeId === "custom" && isOpenRouterEndpoint(endpointUrl)) {
    return OPENROUTER_MODELS;
  }
  return LLM_PROVIDERS[safeId].models;
}

/**
 * Returns alternate preset models ranked by retry-friendliness (deprioritizing rate-limited models).
 *
 * @param {string} providerId
 * @param {string} currentModel
 * @param {string} [endpointUrl=""]
 * @param {LlmSessionUsageSnapshot | null} [usageSnapshot=null]
 * @returns {Readonly<LlmModelOption>[]}
 */
export function suggestFallbackModels(
  providerId,
  currentModel,
  endpointUrl = "",
  usageSnapshot = null,
) {
  const safeId = Object.hasOwn(LLM_PROVIDERS, providerId)
    ? /** @type {LlmProviderId} */ (providerId)
    : "gemini";
  const rawCurrent = typeof currentModel === "string" ? currentModel.trim() : "";
  const normalizedCurrent = safeId === "gemini" ? rawCurrent.replace(/^models\//i, "") : rawCurrent;
  const rateLimitedByModel = new Map();
  if (usageSnapshot && Array.isArray(usageSnapshot.byModel)) {
    for (const entry of usageSnapshot.byModel) {
      if (entry && entry.provider === safeId && typeof entry.model === "string") {
        rateLimitedByModel.set(entry.model, Number(entry.rateLimited) || 0);
      }
    }
  }

  return getModelOptionsForEndpoint(safeId, endpointUrl)
    .map((option, index) => ({ option, index }))
    .filter(({ option }) => option.id !== normalizedCurrent)
    .sort((a, b) => {
      const aHits = (rateLimitedByModel.get(a.option.id) ?? 0) > 0 ? 1 : 0;
      const bHits = (rateLimitedByModel.get(b.option.id) ?? 0) > 0 ? 1 : 0;
      if (aHits !== bHits) return aHits - bHits;
      const aTier = MODEL_TIER_RANK[a.option.tier] ?? 99;
      const bTier = MODEL_TIER_RANK[b.option.tier] ?? 99;
      if (aTier !== bTier) return aTier - bTier;
      return a.index - b.index;
    })
    .map(({ option }) => option);
}

/**
 * Creates an in-memory per-session LLM HTTP request usage tracker.
 *
 * @returns {LlmSessionUsageTracker}
 */
export function createLlmSessionUsageTracker() {
  /** @type {Map<string, LlmModelSessionUsage>} */
  const entries = new Map();
  let totalRequests = 0;
  /** @type {LlmSessionUsageSnapshot["lastRateLimited"]} */
  let lastRateLimited = null;

  function getSnapshot() {
    return {
      totalRequests,
      byModel: Array.from(entries.values(), (entry) => ({ ...entry })),
      lastRateLimited: lastRateLimited ? { ...lastRateLimited } : null,
    };
  }

  function record({ provider, model, status, reason = null, retryAfterSeconds = null }) {
    const key = `${provider}::${model}`;
    const now = Date.now();
    const current = entries.get(key) ?? {
      provider,
      model,
      requests: 0,
      succeeded: 0,
      rateLimited: 0,
      lastStatus: status,
      lastLimitReason: null,
      retryAfterSeconds: null,
      lastRequestAt: now,
    };
    current.requests += 1;
    totalRequests += 1;
    current.lastStatus = status;
    current.lastRequestAt = now;
    if (status === "ok") {
      current.succeeded += 1;
    } else if (status === "rate_limited") {
      current.rateLimited += 1;
      const cleanReason = typeof reason === "string" && reason.trim()
        ? reason.trim()
        : "Rate limit exceeded";
      const cleanRetry = typeof retryAfterSeconds === "number" && Number.isFinite(retryAfterSeconds)
        ? retryAfterSeconds
        : null;
      current.lastLimitReason = cleanReason;
      current.retryAfterSeconds = cleanRetry;
      lastRateLimited = {
        provider,
        model,
        reason: cleanReason,
        retryAfterSeconds: cleanRetry,
        at: now,
      };
    }
    entries.set(key, current);
    return getSnapshot();
  }

  function reset() {
    entries.clear();
    totalRequests = 0;
    lastRateLimited = null;
  }

  return { record, getSnapshot, reset };
}

const defaultSessionUsageTracker = createLlmSessionUsageTracker();

/**
 * Returns a snapshot of in-memory LLM HTTP requests recorded in this session.
 *
 * @returns {LlmSessionUsageSnapshot}
 */
export function getSessionLlmUsage() {
  return defaultSessionUsageTracker.getSnapshot();
}

/**
 * Clears all in-memory LLM HTTP request counts recorded in this session.
 *
 * @returns {void}
 */
export function resetSessionLlmUsage() {
  defaultSessionUsageTracker.reset();
}

function defaultSleep(ms, signal) {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timerId);
      resolve();
    };
    const timerId = setTimeout(() => {
      signal?.removeEventListener?.("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener?.("abort", onAbort, { once: true });
  });
}

/**
 * Creates a pacer enforcing a minimum pause between receiving one LLM response
 * and sending the next request.
 *
 * @param {LlmRequestPacerOptions} [options={}]
 * @returns {LlmRequestPacer}
 */
export function createLlmRequestPacer(options = {}) {
  const pauseMs = typeof options?.minPauseMs === "number" && Number.isFinite(options.minPauseMs)
    ? Math.max(0, options.minPauseMs)
    : MIN_LLM_REQUEST_PAUSE_MS;
  const nowFn = typeof options?.nowFn === "function" ? options.nowFn : () => Date.now();
  const sleepFn = typeof options?.sleepFn === "function" ? options.sleepFn : defaultSleep;
  /** @type {number | null} */
  let lastResponseAt = null;

  async function waitBeforeRequest(signal = null, onWaitStart = null) {
    if (signal?.aborted) return false;
    if (pauseMs <= 0) return true;

    let notifiedWait = false;
    while (lastResponseAt !== null) {
      const beforeWait = nowFn();
      if (beforeWait < lastResponseAt) {
        lastResponseAt = beforeWait;
      }
      const observedResponseAt = lastResponseAt;
      const elapsed = beforeWait - observedResponseAt;
      const remaining = pauseMs - elapsed;
      if (remaining <= 0) break;

      if (!notifiedWait) {
        notifiedWait = true;
        if (typeof onWaitStart === "function") onWaitStart(remaining);
        if (signal?.aborted) return false;
      }

      await sleepFn(remaining, signal);
      if (signal?.aborted) return false;
      // Avoid spinning if a fake sleepFn does not advance nowFn.
      if (lastResponseAt === observedResponseAt && nowFn() <= beforeWait) break;
    }

    return !signal?.aborted;
  }

  function markResponseReceived() {
    lastResponseAt = nowFn();
  }

  function reset() {
    lastResponseAt = null;
  }

  return { waitBeforeRequest, markResponseReceived, reset };
}

const defaultRequestPacer = createLlmRequestPacer();

/**
 * Clears the default module-level LLM request cooldown timestamp.
 *
 * @returns {void}
 */
export function resetLlmRequestPacer() {
  defaultRequestPacer.reset();
}

const LEGACY_MODEL_MIGRATIONS = Object.freeze({
  gemini: Object.freeze({
    "gemini-2.5-flash": "gemini-3.5-flash-lite",
    "gemini-2.0-flash": "gemini-3.5-flash-lite",
    "gemini-1.5-flash": "gemini-3.5-flash-lite",
    "gemini-1.5-pro": "gemini-3.5-flash-lite",
  }),
  openai: Object.freeze({
    "gpt-4o-mini": "gpt-6-luna",
  }),
  anthropic: Object.freeze({
    "claude-3-5-sonnet-latest": "claude-haiku-5-5",
    "claude-3-5-sonnet-20241022": "claude-haiku-5-5",
    "claude-3-5-sonnet-20240620": "claude-haiku-5-5",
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

function parseRetryAfterSeconds(headers) {
  const raw = headers && typeof headers.get === "function" ? headers.get("retry-after") : null;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return null;
  const secs = Math.ceil(Number(trimmed));
  return Number.isFinite(secs) && secs >= 0 ? secs : null;
}

function isCanonicalRateLimitResponse(status, data) {
  if (status === 429 || status === 529 || status === 402) return true;
  const errObj = data && typeof data === "object" && data.error && typeof data.error === "object"
    ? data.error
    : null;
  if (!errObj) return false;
  return (
    errObj.status === "RESOURCE_EXHAUSTED" ||
    errObj.code === "rate_limit_exceeded" ||
    errObj.code === "insufficient_quota" ||
    errObj.type === "insufficient_quota" ||
    errObj.type === "rate_limit_error" ||
    errObj.type === "overloaded_error"
  );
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
  usageTracker = defaultSessionUsageTracker,
  requestPacer = defaultRequestPacer,
  onWaitStart = null,
  onRequestStart = null,
}) {
  if (typeof fetchFn !== "function") {
    return { ok: false, code: "NETWORK", error: "fetch API is unavailable." };
  }

  const cleanConfig = sanitizeLlmConfig(config);
  const tracker = usageTracker && typeof usageTracker.record === "function"
    ? usageTracker
    : defaultSessionUsageTracker;
  const pacer = requestPacer &&
      typeof requestPacer.waitBeforeRequest === "function" &&
      typeof requestPacer.markResponseReceived === "function"
    ? requestPacer
    : defaultRequestPacer;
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

  if (signal?.aborted) {
    return { ok: false, code: "ABORTED", error: "Generation cancelled." };
  }

  const canProceed = await pacer.waitBeforeRequest(signal, onWaitStart);
  if (!canProceed || signal?.aborted) {
    return { ok: false, code: "ABORTED", error: "Generation cancelled." };
  }

  if (typeof onRequestStart === "function") onRequestStart();

  const controller = new AbortController();
  let timedOut = false;
  let externalAborted = Boolean(signal?.aborted);
  const onExternalAbort = () => {
    externalAborted = true;
    controller.abort();
  };

  if (signal && typeof signal.addEventListener === "function") {
    signal.addEventListener("abort", onExternalAbort, { once: true });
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
    pacer.markResponseReceived();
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
      if (isCanonicalRateLimitResponse(res.status, data)) {
        const retryAfterSeconds = parseRetryAfterSeconds(res.headers);
        const errorMsg = `Rate limit exceeded (${res.status}): ${apiMsg}`;
        tracker.record({
          provider: cleanConfig.provider,
          model: cleanConfig.model,
          status: "rate_limited",
          reason: errorMsg,
          retryAfterSeconds,
        });
        return {
          ok: false,
          code: "RATE_LIMIT",
          limitReached: true,
          retryAfterSeconds,
          error: errorMsg,
          provider: cleanConfig.provider,
          model: cleanConfig.model,
        };
      }
      tracker.record({
        provider: cleanConfig.provider,
        model: cleanConfig.model,
        status: "error",
      });
      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          code: "AUTH",
          error: `Authentication failed (${res.status}): ${apiMsg}`,
        };
      }
      return { ok: false, code: "HTTP_ERROR", error: `Provider error (${res.status}): ${apiMsg}` };
    }

    if (!data || typeof data !== "object") {
      tracker.record({
        provider: cleanConfig.provider,
        model: cleanConfig.model,
        status: "error",
      });
      return { ok: false, code: "INVALID_RESPONSE", error: "Provider returned malformed JSON." };
    }

    const rawText = extractTextFromProviderResponse(cleanConfig.provider, data);
    if (!rawText) {
      tracker.record({
        provider: cleanConfig.provider,
        model: cleanConfig.model,
        status: "error",
      });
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

    tracker.record({
      provider: cleanConfig.provider,
      model: cleanConfig.model,
      status: "ok",
    });
    return { ok: true, rawText };
  } catch (err) {
    tracker.record({
      provider: cleanConfig.provider,
      model: cleanConfig.model,
      status: "error",
    });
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
  promptMode = DEFAULT_GENERATION_PROMPT_MODE,
  onStageChange = null,
  signal = null,
  fetchFn = globalThis.fetch,
  timeoutMs = 45000,
  usageTracker = defaultSessionUsageTracker,
  requestPacer = defaultRequestPacer,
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
  const safePromptMode = sanitizeGenerationPromptMode(promptMode);
  const response = await executeLlmRequest({
    config,
    messages: buildRefinementMessages(safePrompt, { promptMode: safePromptMode }),
    signal,
    fetchFn,
    timeoutMs,
    maxTokens: isGemini ? 2048 : 1024,
    temperature: 0.65,
    thinkingLevel: isGemini ? "LOW" : undefined,
    usageTracker,
    requestPacer,
    onWaitStart: () => onStageChange?.("sleeping"),
    onRequestStart: () => onStageChange?.("refining"),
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
  promptMode = DEFAULT_GENERATION_PROMPT_MODE,
  onStageChange = null,
  signal = null,
  fetchFn = globalThis.fetch,
  timeoutMs = 45000,
  usageTracker = defaultSessionUsageTracker,
  requestPacer = defaultRequestPacer,
}) {
  const safePrompt = sanitizePromptDescription(prompt);
  if (!safePrompt && !repairContext) {
    return {
      ok: false,
      code: "CONFIG_ERROR",
      error: "Please enter a description for your avatar.",
    };
  }

  const safePromptMode = sanitizeGenerationPromptMode(promptMode);
  let effectiveRefinedPrompt = sanitizeRefinedPrompt(refinedPrompt);

  if (!repairContext && !skipRefinement) {
    const refineRes = await refineShaderPrompt({
      config,
      prompt: safePrompt,
      promptMode: safePromptMode,
      onStageChange,
      signal,
      fetchFn,
      timeoutMs,
      usageTracker,
      requestPacer,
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

  const requestStage = repairContext ? "repairing" : "generating";

  const messages = repairContext
    ? buildRepairMessages({
      description: safePrompt || "Audio-reactive avatar",
      brokenGlsl: repairContext.brokenGlsl,
      compilerError: repairContext.compilerError,
      attempt: repairContext.attempt ?? 1,
      refinedDescription: effectiveRefinedPrompt,
      promptMode: safePromptMode,
    })
    : buildGenerationMessages(safePrompt, effectiveRefinedPrompt, {
      promptMode: safePromptMode,
    });

  const isGemini = sanitizeLlmConfig(config).provider === "gemini";
  const response = await executeLlmRequest({
    config,
    messages,
    signal,
    fetchFn,
    timeoutMs,
    maxTokens: 8192,
    thinkingLevel: isGemini ? "MEDIUM" : undefined,
    usageTracker,
    requestPacer,
    onWaitStart: () => onStageChange?.("sleeping"),
    onRequestStart: () => onStageChange?.(requestStage),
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
  usageTracker = defaultSessionUsageTracker,
  requestPacer = defaultRequestPacer,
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
    usageTracker,
    requestPacer,
  });
  if (!res.ok) {
    return res;
  }
  return { ok: true, message: "Connection verified." };
}
