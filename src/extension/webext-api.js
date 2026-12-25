import { DEFAULT_AVATAR_SETTINGS, sanitizeAvatarSettings } from "../avatar-settings.js";
import {
  MAX_CUSTOM_GLSL_BYTES,
  MAX_CUSTOM_PROMPT_LENGTH,
  MAX_CUSTOM_TITLE_LENGTH,
} from "../shaders/custom-shader-validator.js";

/**
 * Storage key used across `chrome.storage` / `browser.storage` and `localStorage`.
 * @type {string}
 */
export const AVATAR_STORAGE_KEY = "shaderAvatarSettings";

/**
 * Local-only storage key holding the active custom GLSL shader record.
 * @type {string}
 */
export const CUSTOM_SHADER_STORAGE_KEY = "shaderAvatarCustomShader";

/**
 * Local-only storage key holding BYOK / local LLM provider configuration.
 * @type {string}
 */
export const LLM_CONFIG_STORAGE_KEY = "shaderAvatarLlmConfig";

/**
 * Session/local storage key tracking in-flight custom shader generation state.
 * @type {string}
 */
export const CUSTOM_GEN_STATE_KEY = "shaderAvatarCustomGenState";

/**
 * Local-only storage key holding user-approved custom call-site origin patterns.
 * @type {string}
 */
export const CUSTOM_CALL_SITES_STORAGE_KEY = "shaderAvatarCustomSites";

/**
 * Dynamic content script ID registered for the MAIN-world bridge on custom call sites.
 * @type {string}
 */
export const CUSTOM_MAIN_SCRIPT_ID = "shader-avatar-custom-main";

/**
 * Dynamic content script ID registered for the ISOLATED-world relay on custom call sites.
 * @type {string}
 */
export const CUSTOM_ISOLATED_SCRIPT_ID = "shader-avatar-custom-isolated";

/**
 * Built-in call-site host match patterns declared statically and used for Firefox access grants.
 * @type {readonly string[]}
 */
export const CALL_SITE_ORIGINS = Object.freeze([
  "https://meet.google.com/*",
  "https://*.zoom.us/*",
  "https://app.slack.com/*",
  "https://teams.microsoft.com/*",
  "https://teams.live.com/*",
  "https://*.discord.com/*",
  "https://meet.jit.si/*",
  "https://app.gather.town/*",
  "https://*.webex.com/*",
  "https://*.whereby.com/*",
  "https://webrtc.github.io/*",
  "http://localhost/*",
  "http://127.0.0.1/*",
]);

/**
 * Persistence status of a stored custom shader record.
 * @typedef {"empty" | "ready" | "error"} CustomShaderStatus
 */

/**
 * Sanitized custom GLSL shader record stored strictly in `storage.local`.
 * @typedef {Object} CustomShaderRecord
 * @property {string} glsl - Active GLSL source capped to {@link MAX_CUSTOM_GLSL_BYTES}.
 * @property {string} previousGlsl - Previous GLSL source kept for rollback.
 * @property {string} prompt - Prompt description associated with the shader.
 * @property {string} title - Display title for the shader.
 * @property {number} updatedAt - Non-negative integer millisecond timestamp.
 * @property {CustomShaderStatus} status - Record availability status.
 */

/**
 * Sanitized LLM provider configuration stored strictly in `storage.local`.
 * @typedef {Object} StoredLlmConfig
 * @property {"gemini" | "openai" | "anthropic" | "custom"} provider - Provider identifier.
 * @property {string} endpointUrl - Custom endpoint override or empty string for default.
 * @property {string} model - Custom model override or empty string for default.
 * @property {string} apiKey - Stored API key or empty string.
 */

/**
 * Lifecycle status of an in-flight or completed custom shader generation job.
 * @typedef {"idle" | "refining" | "sleeping" | "generating" | "repairing" | "ready" | "error"} CustomGenStatus
 */

/**
 * Sanitized generation job state persisted in `storage.session` (with local fallback).
 * @typedef {Object} CustomGenState
 * @property {CustomGenStatus} status - Current job status.
 * @property {string} requestId - Unique identifier correlating popup and background work.
 * @property {number} attempt - Current generation or repair attempt count (`0..10`).
 * @property {string} error - Last user-facing error message, or empty string.
 * @property {string} candidateGlsl - Most recent candidate GLSL output.
 * @property {string} prompt - Prompt text associated with the job.
 * @property {number} updatedAt - Non-negative integer millisecond timestamp.
 */

/**
 * Result returned by {@link hasLlmHostPermission} and {@link requestLlmHostPermission}.
 * @typedef {Object} LlmHostPermissionResult
 * @property {boolean} ok - Whether the check or request succeeded.
 * @property {boolean} granted - Whether host permission is granted.
 * @property {string} [origin] - Normalized MV3 origin pattern.
 * @property {boolean} [standalone] - `true` when running outside a WebExtension host.
 * @property {string} [error] - Error message when denied or invalid.
 */

/**
 * Result returned by {@link requestCallSiteHostPermissions}.
 * @typedef {Object} CallSiteHostPermissionResult
 * @property {boolean} ok - Whether the permission request succeeded.
 * @property {boolean} granted - Whether call-site host permissions are granted.
 * @property {string[]} origins - Requested origin match patterns.
 * @property {boolean} standalone - `true` when running outside a WebExtension host.
 * @property {string} [error] - Error message when denied or failed.
 */

/**
 * Result returned by {@link normalizeCallSiteOriginPattern}.
 * @typedef {{ ok: true, originPattern: string, hostLabel: string } | { ok: false, error: string }} NormalizedCallSiteOriginResult
 */

/**
 * Result returned by {@link hasCallSiteHostPermission}.
 * @typedef {Object} CallSitePermissionCheckResult
 * @property {boolean} ok - Whether the origin validated and check ran.
 * @property {boolean} granted - Whether host permission is currently granted.
 * @property {string} [origin] - Normalized MV3 origin match pattern.
 * @property {string} [hostLabel] - Display host label (hostname and optional port).
 * @property {boolean} [standalone] - `true` when running outside a WebExtension host.
 * @property {string} [error] - Error message when invalid or check failed.
 */

/**
 * Result returned by {@link syncCustomCallSiteContentScripts}.
 * @typedef {Object} SyncCustomCallSitesResult
 * @property {boolean} ok - Whether reconciliation succeeded.
 * @property {string[]} origins - Active custom call-site origin patterns after pruning.
 * @property {boolean} mainRegistered - Whether the MAIN-world dynamic script is registered.
 * @property {boolean} isolatedRegistered - Whether the ISOLATED-world dynamic script is registered.
 * @property {string} [error] - Error message if reconciliation failed.
 */

/**
 * Result returned by {@link enableCustomCallSite}.
 * @typedef {Object} EnableCustomCallSiteResult
 * @property {boolean} ok - Whether the enable flow succeeded.
 * @property {boolean} granted - Whether host permission is granted.
 * @property {string} [origin] - Normalized MV3 origin match pattern.
 * @property {string} [hostLabel] - Display host label (hostname and optional port).
 * @property {boolean} [isBuiltIn] - `true` when already covered by {@link CALL_SITE_ORIGINS}.
 * @property {boolean} standalone - `true` when running outside a WebExtension host.
 * @property {string} [error] - Error message when invalid, denied, or failed.
 */

/**
 * Result returned by {@link removeCustomCallSite}.
 * @typedef {Object} RemoveCustomCallSiteResult
 * @property {boolean} ok - Whether removal and re-sync succeeded.
 * @property {string} [origin] - Normalized origin pattern that was removed.
 * @property {boolean} permissionRemoved - Whether the host permission was also revoked.
 * @property {string[]} origins - Remaining stored custom call-site origin patterns.
 * @property {string} [error] - Error message when invalid or failed.
 */

/**
 * Active tab bridge status snapshot returned by {@link queryActiveTabStatus}.
 * @typedef {Object} ActiveTabStatusResult
 * @property {boolean} available - Whether tab status querying succeeded.
 * @property {boolean} injected - Whether the content script responded in the active tab.
 * @property {string} reason - Result code (`"ok"`, `"standalone"`, `"no-tab"`, or `"not-injected"`).
 * @property {any} status - Highest-ranked bridge status object, or `null`.
 * @property {string} tabUrl - Active tab URL when available.
 * @property {number | null} tabId - Active tab ID when available.
 */

/**
 * Default empty {@link CustomShaderRecord} snapshot.
 * @type {Readonly<CustomShaderRecord>}
 */
export const DEFAULT_CUSTOM_SHADER_RECORD = Object.freeze({
  glsl: "",
  previousGlsl: "",
  prompt: "",
  title: "",
  updatedAt: 0,
  status: "empty",
});

/**
 * Default {@link StoredLlmConfig} snapshot targeting Gemini.
 * @type {Readonly<StoredLlmConfig>}
 */
export const DEFAULT_LLM_CONFIG = Object.freeze({
  provider: "gemini",
  endpointUrl: "",
  model: "",
  apiKey: "",
});

/**
 * Default idle {@link CustomGenState} snapshot.
 * @type {Readonly<CustomGenState>}
 */
export const DEFAULT_CUSTOM_GEN_STATE = Object.freeze({
  status: "idle",
  requestId: "",
  attempt: 0,
  error: "",
  candidateGlsl: "",
  prompt: "",
  updatedAt: 0,
});

const LLM_PROVIDER_IDS = ["gemini", "openai", "anthropic", "custom"];
const CUSTOM_SHADER_STATUSES = ["empty", "ready", "error"];
const CUSTOM_GEN_STATUSES = [
  "idle",
  "refining",
  "sleeping",
  "generating",
  "repairing",
  "ready",
  "error",
];

/**
 * @typedef {import("../avatar-settings.js").AvatarSettings} AvatarSettings
 */

let lastWriteStamp = 0;

/**
 * Generates a strictly monotonic millisecond timestamp for storage reconciliation.
 * @returns {number}
 */
function nextUpdatedAt() {
  lastWriteStamp = Math.max(Date.now(), lastWriteStamp + 1);
  return lastWriteStamp;
}

/**
 * Extracts a finite `_updatedAt` timestamp from a stored settings record.
 * @param {unknown} raw
 * @returns {number}
 */
function readUpdatedAt(raw) {
  if (!raw || typeof raw !== "object") return 0;
  const stamp = /** @type {Record<string, unknown>} */ (raw)._updatedAt;
  return typeof stamp === "number" && Number.isFinite(stamp) ? stamp : 0;
}

/**
 * Picks the freshest valid settings snapshot across `[sync, local]` records.
 * Ties favor `sync` so cross-device profiles remain authoritative when equal.
 *
 * @param {unknown} syncVal
 * @param {unknown} localVal
 * @returns {{ raw: unknown, updatedAt: number } | null}
 */
export function selectFreshestStoredSnapshot(syncVal, localVal) {
  const hasSync = Boolean(syncVal && typeof syncVal === "object");
  const hasLocal = Boolean(localVal && typeof localVal === "object");
  if (!hasSync && !hasLocal) return null;
  if (hasSync && !hasLocal) return { raw: syncVal, updatedAt: readUpdatedAt(syncVal) };
  if (!hasSync && hasLocal) return { raw: localVal, updatedAt: readUpdatedAt(localVal) };

  const syncStamp = readUpdatedAt(syncVal);
  const localStamp = readUpdatedAt(localVal);
  if (localStamp > syncStamp) {
    return { raw: localVal, updatedAt: localStamp };
  }
  return { raw: syncVal, updatedAt: syncStamp };
}

/**
 * Returns the active WebExtension namespace (`browser` preferred for Safari/Firefox,
 * falling back to `chrome` for Chromium).
 *
 * @param {any} [root=globalThis]
 * @returns {any}
 */
export function getWebExtApi(root = globalThis) {
  if (!root) return null;
  return root.browser ?? root.chrome ?? null;
}

/**
 * Reads `AvatarSettings` across both `storage.sync` and `storage.local`
 * (selecting whichever snapshot has the newest `_updatedAt` timestamp), falling
 * back to `localStorage` and finally `DEFAULT_AVATAR_SETTINGS`.
 *
 * @param {any} [root=globalThis]
 * @returns {Promise<{ settings: AvatarSettings, found: boolean, updatedAt: number }>}
 */
export async function loadStoredAvatarSettingsWithMeta(root = globalThis) {
  const api = getWebExtApi(root);

  /** @param {any} area */
  async function readArea(area) {
    if (!area || typeof area.get !== "function") return null;
    try {
      const res = await area.get(AVATAR_STORAGE_KEY);
      return res && res[AVATAR_STORAGE_KEY] ? res[AVATAR_STORAGE_KEY] : null;
    } catch {
      return null;
    }
  }

  const [syncVal, localVal] = await Promise.all([
    readArea(api?.storage?.sync),
    readArea(api?.storage?.local),
  ]);

  const freshest = selectFreshestStoredSnapshot(syncVal, localVal);
  if (freshest) {
    return {
      settings: sanitizeAvatarSettings(freshest.raw),
      found: true,
      updatedAt: freshest.updatedAt,
    };
  }

  try {
    const raw = root?.localStorage?.getItem?.(AVATAR_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        settings: sanitizeAvatarSettings(parsed),
        found: true,
        updatedAt: readUpdatedAt(parsed),
      };
    }
  } catch {
    // Ignore localStorage unavailability or malformed JSON
  }

  return {
    settings: sanitizeAvatarSettings(DEFAULT_AVATAR_SETTINGS),
    found: false,
    updatedAt: 0,
  };
}

/**
 * Reads `AvatarSettings` from `storage.sync` / `storage.local` (timestamp-reconciled),
 * falling back to `localStorage` and defaults.
 *
 * @param {any} [root=globalThis]
 * @returns {Promise<AvatarSettings>}
 */
export async function loadStoredAvatarSettings(root = globalThis) {
  const result = await loadStoredAvatarSettingsWithMeta(root);
  return result.settings;
}

/**
 * Persists sanitized `AvatarSettings` with a monotonic `_updatedAt` stamp to
 * both `storage.local` and `storage.sync` independently (so `storage.sync`
 * quota errors never leave stale `storage.sync` snapshots shadowing newer
 * `storage.local` writes), and mirrors to `localStorage` when available.
 *
 * @param {unknown} settings
 * @param {any} [root=globalThis]
 * @returns {Promise<AvatarSettings>}
 */
export async function saveStoredAvatarSettings(settings, root = globalThis) {
  const clean = sanitizeAvatarSettings(settings);
  const stamp = nextUpdatedAt();
  const payload = { ...clean, _updatedAt: stamp };
  const api = getWebExtApi(root);

  const writes = [];
  for (const area of [api?.storage?.local, api?.storage?.sync]) {
    if (area && typeof area.set === "function") {
      writes.push(
        Promise.resolve()
          .then(() => area.set({ [AVATAR_STORAGE_KEY]: payload }))
          .catch(() => {
            // Ignore per-area quota or iCloud-sync failures; timestamp reconciliation
            // ensures the surviving area wins on subsequent reads.
          }),
      );
    }
  }
  await Promise.all(writes);

  try {
    root?.localStorage?.setItem?.(AVATAR_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore localStorage unavailability or quota errors
  }

  return clean;
}

/**
 * Subscribes to `storage.onChanged` updates for {@link AVATAR_STORAGE_KEY},
 * ignoring stale `_updatedAt` echoes older than already-observed updates.
 *
 * @param {(next: AvatarSettings) => void} onChange
 * @param {any} [root=globalThis]
 * @returns {() => void} Unsubscribe callback.
 */
export function subscribeAvatarSettingsChanges(onChange, root = globalThis) {
  const api = getWebExtApi(root);
  const onChanged = api?.storage?.onChanged;
  if (!onChanged || typeof onChanged.addListener !== "function") {
    return () => {};
  }

  let latestObservedStamp = 0;

  /** @param {Record<string, any>} changes */
  function listener(changes) {
    const change = changes?.[AVATAR_STORAGE_KEY];
    if (!change || !change.newValue) return;
    const stamp = readUpdatedAt(change.newValue);
    if (stamp > 0) {
      if (stamp < latestObservedStamp) return;
      latestObservedStamp = stamp;
    }
    onChange(sanitizeAvatarSettings(change.newValue));
  }

  onChanged.addListener(listener);
  return () => {
    if (typeof onChanged.removeListener === "function") {
      onChanged.removeListener(listener);
    }
  };
}

/**
 * Updates the toolbar action badge (`"ON"` or `""`) safely across Chrome and Safari.
 *
 * @param {boolean} enabled
 * @param {any} [root=globalThis]
 * @returns {Promise<void>}
 */
export async function updateExtensionBadge(enabled, root = globalThis) {
  const api = getWebExtApi(root);
  if (!api?.action || typeof api.action.setBadgeText !== "function") return;
  try {
    await api.action.setBadgeText({ text: enabled ? "ON" : "" });
    if (enabled && typeof api.action.setBadgeBackgroundColor === "function") {
      await api.action.setBadgeBackgroundColor({ color: "#22d3ee" });
    }
    if (enabled && typeof api.action.setBadgeTextColor === "function") {
      await api.action.setBadgeTextColor({ color: "#0b0d12" });
    }
  } catch {
    // Ignore badge errors on platforms without badge color support
  }
}

/**
 * Opens the extension's Setup & Privacy options page, falling back to
 * `window.open` when running in a standalone preview tab.
 *
 * @param {string} [fallbackUrl="options.html"]
 * @param {any} [root=globalThis]
 * @returns {Promise<void>}
 */
export async function openExtensionOptions(fallbackUrl = "options.html", root = globalThis) {
  const api = getWebExtApi(root);
  const isCustomTarget = typeof fallbackUrl === "string" &&
    (fallbackUrl.includes("#") || fallbackUrl.includes("?") || fallbackUrl !== "options.html");
  const resolvedUrl = api?.runtime && typeof api.runtime.getURL === "function"
    ? api.runtime.getURL(fallbackUrl)
    : fallbackUrl;

  if (isCustomTarget) {
    if (api?.tabs && typeof api.tabs.create === "function") {
      try {
        await api.tabs.create({ url: resolvedUrl });
        return;
      } catch {
        // Fall through to window.open / openOptionsPage
      }
    }
    if (typeof root?.open === "function") {
      root.open(resolvedUrl, "_blank", "noopener");
      return;
    }
  }

  if (api?.runtime && typeof api.runtime.openOptionsPage === "function") {
    try {
      await api.runtime.openOptionsPage();
      return;
    } catch {
      // Fall back to opening options.html in a new tab
    }
  }
  if (typeof root?.open === "function") {
    root.open(fallbackUrl, "_blank", "noopener");
  }
}

/**
 * Ranks tab bridge status candidates so active call frames win over idle subframes.
 * @param {any} status
 * @returns {number}
 */
function scoreTabStatus(status) {
  if (!status || typeof status !== "object") return 0;
  const activeCount = (status.activeVideoSessions ?? 0) + (status.activeAudioPipelines ?? 0);
  if (activeCount > 0) return 100 + activeCount;
  if (status.cameraLayerRunning || status.audioReactiveRunning) return 50;
  if (status.installed) return 10;
  return 1;
}

/**
 * Queries the active tab's content script (aggregating across frames when
 * `webNavigation.getAllFrames` is available) for its live avatar bridge status.
 * Distinguishes uninjected tabs (`injected: false`) from idle injected tabs.
 *
 * @param {any} [root=globalThis]
 * @returns {Promise<ActiveTabStatusResult>}
 */
export async function queryActiveTabStatus(root = globalThis) {
  const api = getWebExtApi(root);
  if (
    !api?.tabs || typeof api.tabs.query !== "function" || typeof api.tabs.sendMessage !== "function"
  ) {
    return {
      available: false,
      injected: false,
      reason: "standalone",
      status: null,
      tabUrl: "",
      tabId: null,
    };
  }
  let tabUrl = "";
  let tabId = null;
  try {
    const tabs = await api.tabs.query({ active: true, currentWindow: true });
    const tab = tabs?.[0];
    tabUrl = typeof tab?.url === "string" ? tab.url : "";
    tabId = typeof tab?.id === "number" ? tab.id : null;
    if (!tabId) {
      return {
        available: false,
        injected: false,
        reason: "no-tab",
        status: null,
        tabUrl,
        tabId: null,
      };
    }

    if (api.webNavigation && typeof api.webNavigation.getAllFrames === "function") {
      try {
        const frames = await api.webNavigation.getAllFrames({ tabId });
        if (Array.isArray(frames) && frames.length > 0) {
          const settled = await Promise.allSettled(
            frames.map((f) =>
              api.tabs.sendMessage(tabId, { type: "GET_TAB_STATUS" }, { frameId: f.frameId })
            ),
          );
          const fulfilled = settled
            .filter((r) => r.status === "fulfilled" && r.value)
            .map((r) => /** @type {PromiseFulfilledResult<any>} */ (r).value);
          if (fulfilled.length > 0) {
            let bestStatus = fulfilled[0]?.status ?? null;
            let bestScore = scoreTabStatus(bestStatus);
            for (let i = 1; i < fulfilled.length; i++) {
              const s = fulfilled[i]?.status ?? null;
              const score = scoreTabStatus(s);
              if (score > bestScore) {
                bestScore = score;
                bestStatus = s;
              }
            }
            return {
              available: true,
              injected: true,
              reason: "ok",
              status: bestStatus,
              tabUrl,
              tabId,
            };
          }
        }
      } catch {
        // Fall through to single-tab sendMessage
      }
    }

    const resp = await api.tabs.sendMessage(tabId, { type: "GET_TAB_STATUS" });
    return {
      available: true,
      injected: true,
      reason: "ok",
      status: resp?.status ?? null,
      tabUrl,
      tabId,
    };
  } catch {
    return {
      available: false,
      injected: false,
      reason: "not-injected",
      status: null,
      tabUrl,
      tabId,
    };
  }
}

function capGlslString(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (new TextEncoder().encode(trimmed).length > MAX_CUSTOM_GLSL_BYTES) {
    return "";
  }
  return trimmed;
}

function sanitizeUpdatedAt(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : 0;
}

/**
 * Sanitizes and bounds a persisted custom shader record.
 *
 * @param {unknown} raw
 * @returns {CustomShaderRecord}
 */
export function sanitizeCustomShaderRecord(raw) {
  const src = raw && typeof raw === "object" ? /** @type {Record<string, any>} */ (raw) : {};
  const glsl = capGlslString(src.glsl);
  const previousGlsl = capGlslString(src.previousGlsl);
  const status = CUSTOM_SHADER_STATUSES.includes(src.status)
    ? src.status
    : (glsl ? "ready" : "empty");
  return {
    glsl,
    previousGlsl,
    prompt: typeof src.prompt === "string"
      ? src.prompt.trim().slice(0, MAX_CUSTOM_PROMPT_LENGTH)
      : "",
    title: typeof src.title === "string" ? src.title.trim().slice(0, MAX_CUSTOM_TITLE_LENGTH) : "",
    updatedAt: sanitizeUpdatedAt(src.updatedAt),
    status,
  };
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

/**
 * Sanitizes and bounds stored LLM provider configuration fields.
 *
 * @param {unknown} raw
 * @returns {StoredLlmConfig}
 */
export function sanitizeLlmConfig(raw) {
  const src = raw && typeof raw === "object" ? /** @type {Record<string, any>} */ (raw) : {};
  const provider = LLM_PROVIDER_IDS.includes(src.provider) ? src.provider : "gemini";
  const rawModel = typeof src.model === "string" ? src.model.trim().slice(0, 120) : "";
  const normalizedModel = provider === "gemini" ? rawModel.replace(/^models\//i, "") : rawModel;
  const migrations = /** @type {Record<string, Record<string, string>>} */ (
    LEGACY_MODEL_MIGRATIONS
  )[provider];
  const model = normalizedModel && migrations && Object.hasOwn(migrations, normalizedModel)
    ? migrations[normalizedModel]
    : normalizedModel;
  return {
    provider,
    endpointUrl: typeof src.endpointUrl === "string" ? src.endpointUrl.trim().slice(0, 500) : "",
    model,
    apiKey: typeof src.apiKey === "string" ? src.apiKey.trim().slice(0, 512) : "",
  };
}

/**
 * Sanitizes and bounds persisted custom shader generation job state.
 *
 * @param {unknown} raw
 * @returns {CustomGenState}
 */
export function sanitizeCustomGenState(raw) {
  const src = raw && typeof raw === "object" ? /** @type {Record<string, any>} */ (raw) : {};
  const status = CUSTOM_GEN_STATUSES.includes(src.status) ? src.status : "idle";
  const attempt =
    typeof src.attempt === "number" && Number.isFinite(src.attempt) && src.attempt >= 0
      ? Math.min(10, Math.trunc(src.attempt))
      : 0;
  return {
    status,
    requestId: typeof src.requestId === "string" ? src.requestId.trim().slice(0, 100) : "",
    attempt,
    error: typeof src.error === "string" ? src.error.trim().slice(0, 1000) : "",
    candidateGlsl: capGlslString(src.candidateGlsl),
    prompt: typeof src.prompt === "string"
      ? src.prompt.trim().slice(0, MAX_CUSTOM_PROMPT_LENGTH)
      : "",
    updatedAt: sanitizeUpdatedAt(src.updatedAt),
  };
}

async function readLocalOnlyKey(key, root = globalThis) {
  const api = getWebExtApi(root);
  const localArea = api?.storage?.local;
  if (localArea && typeof localArea.get === "function") {
    try {
      const res = await localArea.get(key);
      if (res && res[key] !== undefined) return res[key];
    } catch {
      // Ignore storage.local read error and fall back to localStorage
    }
  }
  try {
    const raw = root?.localStorage?.getItem?.(key);
    if (raw) return JSON.parse(raw);
  } catch {
    // Ignore localStorage unavailability or malformed JSON
  }
  return null;
}

async function writeLocalOnlyKey(key, payload, root = globalThis) {
  const api = getWebExtApi(root);
  const localArea = api?.storage?.local;
  if (localArea && typeof localArea.set === "function") {
    try {
      await localArea.set({ [key]: payload });
    } catch {
      // Ignore storage.local write error
    }
  }
  try {
    root?.localStorage?.setItem?.(key, JSON.stringify(payload));
  } catch {
    // Ignore localStorage unavailability or quota errors
  }
}

/**
 * Loads the stored custom GLSL shader record strictly from `storage.local` (never `storage.sync`).
 * @param {any} [root=globalThis]
 * @returns {Promise<CustomShaderRecord>}
 */
export async function loadCustomShaderRecord(root = globalThis) {
  const val = await readLocalOnlyKey(CUSTOM_SHADER_STORAGE_KEY, root);
  return sanitizeCustomShaderRecord(val ?? DEFAULT_CUSTOM_SHADER_RECORD);
}

/**
 * Persists the custom GLSL shader record strictly to `storage.local` (never `storage.sync`).
 * @param {unknown} record
 * @param {any} [root=globalThis]
 * @returns {Promise<CustomShaderRecord>}
 */
export async function saveCustomShaderRecord(record, root = globalThis) {
  const clean = sanitizeCustomShaderRecord(record);
  await writeLocalOnlyKey(CUSTOM_SHADER_STORAGE_KEY, clean, root);
  return clean;
}

/**
 * Subscribes to `storage.onChanged` updates for {@link CUSTOM_SHADER_STORAGE_KEY}.
 * @param {(record: CustomShaderRecord) => void} onChange
 * @param {any} [root=globalThis]
 * @returns {() => void}
 */
export function subscribeCustomShaderChanges(onChange, root = globalThis) {
  const api = getWebExtApi(root);
  const onChanged = api?.storage?.onChanged;
  if (!onChanged || typeof onChanged.addListener !== "function") {
    return () => {};
  }
  /** @param {Record<string, any>} changes @param {string} [areaName] */
  function listener(changes, areaName) {
    if (areaName && areaName !== "local") return;
    const change = changes?.[CUSTOM_SHADER_STORAGE_KEY];
    if (!change || !change.newValue) return;
    onChange(sanitizeCustomShaderRecord(change.newValue));
  }
  onChanged.addListener(listener);
  return () => {
    if (typeof onChanged.removeListener === "function") {
      onChanged.removeListener(listener);
    }
  };
}

/**
 * Loads LLM provider configuration strictly from `storage.local` (never `storage.sync`).
 * @param {any} [root=globalThis]
 * @returns {Promise<StoredLlmConfig>}
 */
export async function loadLlmConfig(root = globalThis) {
  const val = await readLocalOnlyKey(LLM_CONFIG_STORAGE_KEY, root);
  return sanitizeLlmConfig(val ?? DEFAULT_LLM_CONFIG);
}

/**
 * Persists LLM provider configuration strictly to `storage.local` (never `storage.sync`).
 * @param {unknown} config
 * @param {any} [root=globalThis]
 * @returns {Promise<StoredLlmConfig>}
 */
export async function saveLlmConfig(config, root = globalThis) {
  const clean = sanitizeLlmConfig(config);
  await writeLocalOnlyKey(LLM_CONFIG_STORAGE_KEY, clean, root);
  return clean;
}

/**
 * Clears the stored LLM API key in `storage.local` while preserving provider/endpoint/model.
 * @param {any} [root=globalThis]
 * @returns {Promise<StoredLlmConfig>}
 */
export async function clearLlmApiKey(root = globalThis) {
  const existing = await loadLlmConfig(root);
  return await saveLlmConfig({ ...existing, apiKey: "" }, root);
}

/**
 * Loads in-flight custom shader generation state from `storage.session` (with `storage.local` fallback).
 * @param {any} [root=globalThis]
 * @returns {Promise<CustomGenState>}
 */
export async function loadCustomGenState(root = globalThis) {
  const api = getWebExtApi(root);
  const sessionArea = api?.storage?.session;
  if (sessionArea && typeof sessionArea.get === "function") {
    try {
      const res = await sessionArea.get(CUSTOM_GEN_STATE_KEY);
      if (res && res[CUSTOM_GEN_STATE_KEY] !== undefined) {
        return sanitizeCustomGenState(res[CUSTOM_GEN_STATE_KEY]);
      }
    } catch {
      // Fall back to storage.local
    }
  }
  const localVal = await readLocalOnlyKey(CUSTOM_GEN_STATE_KEY, root);
  return sanitizeCustomGenState(localVal ?? DEFAULT_CUSTOM_GEN_STATE);
}

/**
 * Persists in-flight custom shader generation state to `storage.session` (with `storage.local` fallback).
 * @param {unknown} state
 * @param {any} [root=globalThis]
 * @returns {Promise<CustomGenState>}
 */
export async function saveCustomGenState(state, root = globalThis) {
  const clean = sanitizeCustomGenState({
    ...(state && typeof state === "object" ? state : {}),
    updatedAt: state && typeof state === "object" && "updatedAt" in state && state.updatedAt
      ? state.updatedAt
      : nextUpdatedAt(),
  });
  const api = getWebExtApi(root);
  const sessionArea = api?.storage?.session;
  if (sessionArea && typeof sessionArea.set === "function") {
    try {
      await sessionArea.set({ [CUSTOM_GEN_STATE_KEY]: clean });
      return clean;
    } catch {
      // Fall back to storage.local
    }
  }
  await writeLocalOnlyKey(CUSTOM_GEN_STATE_KEY, clean, root);
  return clean;
}

/**
 * Subscribes to `storage.onChanged` updates for {@link CUSTOM_GEN_STATE_KEY}.
 * @param {(state: CustomGenState) => void} onChange
 * @param {any} [root=globalThis]
 * @returns {() => void}
 */
export function subscribeCustomGenStateChanges(onChange, root = globalThis) {
  const api = getWebExtApi(root);
  const onChanged = api?.storage?.onChanged;
  if (!onChanged || typeof onChanged.addListener !== "function") {
    return () => {};
  }
  /** @param {Record<string, any>} changes @param {string} [areaName] */
  function listener(changes, areaName) {
    if (areaName && areaName !== "session" && areaName !== "local") return;
    const change = changes?.[CUSTOM_GEN_STATE_KEY];
    if (!change || !change.newValue) return;
    onChange(sanitizeCustomGenState(change.newValue));
  }
  onChanged.addListener(listener);
  return () => {
    if (typeof onChanged.removeListener === "function") {
      onChanged.removeListener(listener);
    }
  };
}

/**
 * Validates an LLM endpoint URL and normalizes its Manifest V3 host permission pattern.
 * Allows `https:` URLs or `http:` strictly on `localhost` / `127.0.0.1`.
 *
 * @param {unknown} endpointUrl
 * @returns {{ ok: true, originPattern: string } | { ok: false, error: string }}
 */
export function normalizeLlmOriginPattern(endpointUrl) {
  if (typeof endpointUrl !== "string" || !endpointUrl.trim()) {
    return { ok: false, error: "Endpoint URL is required." };
  }
  let parsed;
  try {
    parsed = new URL(endpointUrl.trim());
  } catch {
    return { ok: false, error: "Endpoint URL is not a valid URL." };
  }
  const isLocalHttp = parsed.protocol === "http:" &&
    (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
  if (parsed.protocol !== "https:" && !isLocalHttp) {
    return {
      ok: false,
      error:
        "Endpoint URL must use https:// (or http://localhost / http://127.0.0.1 for local models).",
    };
  }
  return { ok: true, originPattern: `${parsed.origin}/*` };
}

/**
 * Checks whether optional host permission is granted for an LLM endpoint.
 * @param {unknown} endpointUrl
 * @param {any} [root=globalThis]
 * @returns {Promise<LlmHostPermissionResult>}
 */
export async function hasLlmHostPermission(endpointUrl, root = globalThis) {
  const norm = normalizeLlmOriginPattern(endpointUrl);
  if (!norm.ok) return { ok: false, granted: false, error: norm.error };
  const api = getWebExtApi(root);
  if (!api?.permissions || typeof api.permissions.contains !== "function") {
    return { ok: true, granted: true, origin: norm.originPattern, standalone: true };
  }
  try {
    const granted = await api.permissions.contains({ origins: [norm.originPattern] });
    return { ok: true, granted: Boolean(granted), origin: norm.originPattern, standalone: false };
  } catch {
    return {
      ok: false,
      granted: false,
      origin: norm.originPattern,
      error: "Failed to check host permission.",
    };
  }
}

/**
 * Requests optional host permission for an LLM endpoint (must be triggered by a user gesture).
 * @param {unknown} endpointUrl
 * @param {any} [root=globalThis]
 * @returns {Promise<LlmHostPermissionResult>}
 */
export async function requestLlmHostPermission(endpointUrl, root = globalThis) {
  const norm = normalizeLlmOriginPattern(endpointUrl);
  if (!norm.ok) return { ok: false, granted: false, error: norm.error };
  const api = getWebExtApi(root);
  if (!api?.permissions || typeof api.permissions.request !== "function") {
    return { ok: true, granted: true, origin: norm.originPattern, standalone: true };
  }
  try {
    const granted = await api.permissions.request({ origins: [norm.originPattern] });
    return {
      ok: Boolean(granted),
      granted: Boolean(granted),
      origin: norm.originPattern,
      standalone: false,
      ...(granted ? {} : { error: `Host permission denied for ${norm.originPattern}.` }),
    };
  } catch (err) {
    const msg = err && typeof err === "object" && "message" in err
      ? String(err.message)
      : "Host permission request failed.";
    return { ok: false, granted: false, origin: norm.originPattern, error: msg };
  }
}

/**
 * Requests optional call-site host permissions synchronously in the caller's
 * user gesture turn so Firefox MV3 accepts `permissions.request()`.
 * @param {any} [root=globalThis]
 * @returns {Promise<CallSiteHostPermissionResult>}
 */
export function requestCallSiteHostPermissions(root = globalThis) {
  const origins = [...CALL_SITE_ORIGINS];
  const api = getWebExtApi(root);
  if (!api?.permissions || typeof api.permissions.request !== "function") {
    return Promise.resolve({ ok: true, granted: true, origins, standalone: true });
  }
  try {
    return Promise.resolve(api.permissions.request({ origins }))
      .then((granted) => ({
        ok: Boolean(granted),
        granted: Boolean(granted),
        origins,
        standalone: false,
        ...(granted ? {} : { error: "Call site host permissions were not granted." }),
      }))
      .catch((err) => {
        const msg = err && typeof err === "object" && "message" in err
          ? String(err.message)
          : "Call site host permission request failed.";
        return { ok: false, granted: false, origins, standalone: false, error: msg };
      });
  } catch (err) {
    const msg = err && typeof err === "object" && "message" in err
      ? String(err.message)
      : "Call site host permission request failed.";
    return Promise.resolve({ ok: false, granted: false, origins, standalone: false, error: msg });
  }
}

const MAX_CUSTOM_CALL_SITES = 50;
const RESTRICTED_STORE_HOSTS = new Set(["chromewebstore.google.com", "addons.mozilla.org"]);
const DEFAULT_LLM_ORIGINS = Object.freeze({
  gemini: "https://generativelanguage.googleapis.com/*",
  openai: "https://api.openai.com/*",
  anthropic: "https://api.anthropic.com/*",
});

/**
 * Validates a call-site URL or origin pattern and normalizes it to an MV3 origin match pattern.
 * Allows `https://` hosts or `http://localhost` / `http://127.0.0.1`, rejecting restricted
 * browser schemes, wildcard hostnames, and extension web store domains.
 *
 * @param {unknown} rawUrl
 * @returns {NormalizedCallSiteOriginResult}
 */
export function normalizeCallSiteOriginPattern(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    return { ok: false, error: "Call site URL is required." };
  }
  const trimmed = rawUrl.trim();
  const candidate = trimmed.endsWith("/*") ? trimmed.slice(0, -2) : trimmed;
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, error: "Enter a valid HTTPS URL (e.g., https://calls.example.com)." };
  }
  const hostname = parsed.hostname.toLowerCase();
  const isLocalHttp = parsed.protocol === "http:" &&
    (hostname === "localhost" || hostname === "127.0.0.1");
  if (parsed.protocol !== "https:" && !isLocalHttp) {
    return {
      ok: false,
      error: "Call site URL must use https:// (or http://localhost / http://127.0.0.1).",
    };
  }
  if (!hostname || hostname.includes("*")) {
    return { ok: false, error: "Call site URL must specify a concrete hostname." };
  }
  if (
    RESTRICTED_STORE_HOSTS.has(hostname) ||
    (hostname === "chrome.google.com" &&
      (parsed.pathname === "/webstore" || parsed.pathname.startsWith("/webstore/")))
  ) {
    return { ok: false, error: "Extensions cannot run on browser web store pages." };
  }
  return {
    ok: true,
    originPattern: `${parsed.origin}/*`,
    hostLabel: parsed.host,
  };
}

/**
 * Checks whether a call-site URL or origin pattern is already covered by {@link CALL_SITE_ORIGINS}.
 * Supports wildcard subdomain entries such as `https://*.zoom.us/*`.
 *
 * @param {unknown} originPattern
 * @returns {boolean}
 */
export function isBuiltInCallSiteOrigin(originPattern) {
  const norm = normalizeCallSiteOriginPattern(originPattern);
  if (!norm.ok) return false;
  let candidate;
  try {
    candidate = new URL(norm.originPattern.slice(0, -2));
  } catch {
    return false;
  }
  const candHost = candidate.hostname.toLowerCase();
  for (const builtIn of CALL_SITE_ORIGINS) {
    const match = builtIn.match(/^(https?:)\/\/([^/]+)\/\*$/i);
    if (!match) continue;
    const scheme = match[1].toLowerCase();
    const patternHost = match[2].toLowerCase();
    if (candidate.protocol !== scheme) continue;
    if (patternHost.startsWith("*.")) {
      const base = patternHost.slice(2);
      if (candHost === base || candHost.endsWith(`.${base}`)) return true;
    } else if (candHost === patternHost) {
      return true;
    }
  }
  return false;
}

/**
 * Normalizes, deduplicates, excludes built-in sites, and caps a custom call-site list at 50 entries.
 *
 * @param {unknown} raw
 * @returns {string[]}
 */
export function sanitizeCustomCallSites(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const entry of raw) {
    const norm = normalizeCallSiteOriginPattern(entry);
    if (!norm.ok || isBuiltInCallSiteOrigin(norm.originPattern)) continue;
    if (seen.has(norm.originPattern)) continue;
    seen.add(norm.originPattern);
    out.push(norm.originPattern);
    if (out.length >= MAX_CUSTOM_CALL_SITES) break;
  }
  return out;
}

/**
 * Loads user-added custom call-site origin patterns strictly from `storage.local`.
 * @param {any} [root=globalThis]
 * @returns {Promise<string[]>}
 */
export async function loadCustomCallSites(root = globalThis) {
  const raw = await readLocalOnlyKey(CUSTOM_CALL_SITES_STORAGE_KEY, root);
  return sanitizeCustomCallSites(raw);
}

/**
 * Persists sanitized custom call-site origin patterns strictly to `storage.local`.
 * @param {unknown} origins
 * @param {any} [root=globalThis]
 * @returns {Promise<string[]>}
 */
export async function saveCustomCallSites(origins, root = globalThis) {
  const clean = sanitizeCustomCallSites(origins);
  await writeLocalOnlyKey(CUSTOM_CALL_SITES_STORAGE_KEY, clean, root);
  return clean;
}

/**
 * Checks whether optional host permission is currently granted for a call-site URL or origin.
 * @param {unknown} originPattern
 * @param {any} [root=globalThis]
 * @returns {Promise<CallSitePermissionCheckResult>}
 */
export async function hasCallSiteHostPermission(originPattern, root = globalThis) {
  const norm = normalizeCallSiteOriginPattern(originPattern);
  if (!norm.ok) return { ok: false, granted: false, error: norm.error };
  const api = getWebExtApi(root);
  if (!api?.permissions || typeof api.permissions.contains !== "function") {
    return {
      ok: true,
      granted: true,
      origin: norm.originPattern,
      hostLabel: norm.hostLabel,
      standalone: true,
    };
  }
  try {
    const granted = await api.permissions.contains({ origins: [norm.originPattern] });
    return {
      ok: true,
      granted: Boolean(granted),
      origin: norm.originPattern,
      hostLabel: norm.hostLabel,
      standalone: false,
    };
  } catch {
    return {
      ok: false,
      granted: false,
      origin: norm.originPattern,
      hostLabel: norm.hostLabel,
      error: "Failed to check host permission.",
    };
  }
}

async function unregisterCustomScripts(scripting) {
  const targetIds = [CUSTOM_MAIN_SCRIPT_ID, CUSTOM_ISOLATED_SCRIPT_ID];
  if (typeof scripting.getRegisteredContentScripts === "function") {
    try {
      const existing = await scripting.getRegisteredContentScripts({ ids: targetIds });
      const idsToRemove = Array.isArray(existing)
        ? existing.map((s) => s?.id).filter((id) => targetIds.includes(id))
        : [];
      if (idsToRemove.length > 0) {
        await scripting.unregisterContentScripts({ ids: idsToRemove });
      }
      return;
    } catch {
      // Fall back to unregistering IDs individually
    }
  }
  for (const id of targetIds) {
    try {
      await scripting.unregisterContentScripts({ ids: [id] });
    } catch {
      // Script ID may not be registered yet
    }
  }
}

/**
 * Reconciles stored custom call sites with granted host permissions, pruning revoked origins
 * from `storage.local` and updating dynamic `document_start` content script registrations.
 * Falls back to registering only the `ISOLATED` script when `world: "MAIN"` throws (Safari 16.4).
 *
 * @param {any} [root=globalThis]
 * @returns {Promise<SyncCustomCallSitesResult>}
 */
export async function syncCustomCallSiteContentScripts(root = globalThis) {
  const api = getWebExtApi(root);
  const stored = await loadCustomCallSites(root);
  const activeOrigins = [];

  if (api?.permissions && typeof api.permissions.contains === "function") {
    for (const origin of stored) {
      try {
        const granted = await api.permissions.contains({ origins: [origin] });
        if (granted) activeOrigins.push(origin);
      } catch {
        // Treat failed permission lookup as ungranted for this origin
      }
    }
  } else {
    activeOrigins.push(...stored);
  }

  if (
    activeOrigins.length !== stored.length ||
    activeOrigins.some((origin, idx) => origin !== stored[idx])
  ) {
    await saveCustomCallSites(activeOrigins, root);
  }

  const scripting = api?.scripting;
  if (
    !scripting ||
    typeof scripting.registerContentScripts !== "function" ||
    typeof scripting.unregisterContentScripts !== "function"
  ) {
    return {
      ok: true,
      origins: activeOrigins,
      mainRegistered: false,
      isolatedRegistered: false,
    };
  }

  try {
    await unregisterCustomScripts(scripting);
    if (activeOrigins.length === 0) {
      return {
        ok: true,
        origins: [],
        mainRegistered: false,
        isolatedRegistered: false,
      };
    }

    const mainScript = {
      id: CUSTOM_MAIN_SCRIPT_ID,
      matches: [...activeOrigins],
      js: ["page-bridge.js"],
      world: "MAIN",
      runAt: "document_start",
      allFrames: true,
      persistAcrossSessions: true,
    };
    const isolatedScript = {
      id: CUSTOM_ISOLATED_SCRIPT_ID,
      matches: [...activeOrigins],
      js: ["content-script.js"],
      world: "ISOLATED",
      runAt: "document_start",
      allFrames: true,
      persistAcrossSessions: true,
    };

    let mainRegistered = false;
    let isolatedRegistered = false;
    try {
      await scripting.registerContentScripts([mainScript, isolatedScript]);
      mainRegistered = true;
      isolatedRegistered = true;
    } catch {
      // Safari 16.4 may reject world: "MAIN"; keep ISOLATED script active for fallback injection
      await scripting.registerContentScripts([isolatedScript]);
      isolatedRegistered = true;
    }

    return {
      ok: true,
      origins: activeOrigins,
      mainRegistered,
      isolatedRegistered,
    };
  } catch (err) {
    const msg = err && typeof err === "object" && "message" in err
      ? String(err.message)
      : "Failed to sync custom call-site content scripts.";
    return {
      ok: false,
      origins: activeOrigins,
      mainRegistered: false,
      isolatedRegistered: false,
      error: msg,
    };
  }
}

/**
 * Requests host permission for a single call-site origin synchronously inside the caller's
 * user gesture turn, then persists non-built-in origins to `storage.local` and re-syncs
 * dynamic content scripts.
 *
 * @param {unknown} rawUrlOrOrigin
 * @param {any} [root=globalThis]
 * @returns {Promise<EnableCustomCallSiteResult>}
 */
export function enableCustomCallSite(rawUrlOrOrigin, root = globalThis) {
  const norm = normalizeCallSiteOriginPattern(rawUrlOrOrigin);
  if (!norm.ok) {
    return Promise.resolve({
      ok: false,
      granted: false,
      standalone: false,
      error: norm.error,
    });
  }
  const { originPattern, hostLabel } = norm;
  const isBuiltIn = isBuiltInCallSiteOrigin(originPattern);
  const api = getWebExtApi(root);
  if (!api?.permissions || typeof api.permissions.request !== "function") {
    return Promise.resolve({
      ok: true,
      granted: true,
      origin: originPattern,
      hostLabel,
      isBuiltIn,
      standalone: true,
    });
  }

  let reqPromise;
  try {
    reqPromise = Promise.resolve(api.permissions.request({ origins: [originPattern] }));
  } catch (err) {
    const msg = err && typeof err === "object" && "message" in err
      ? String(err.message)
      : "Host permission request failed.";
    return Promise.resolve({
      ok: false,
      granted: false,
      origin: originPattern,
      hostLabel,
      isBuiltIn,
      standalone: false,
      error: msg,
    });
  }

  return reqPromise
    .then(async (granted) => {
      if (!granted) {
        return {
          ok: false,
          granted: false,
          origin: originPattern,
          hostLabel,
          isBuiltIn,
          standalone: false,
          error: `Site access denied for ${hostLabel}.`,
        };
      }
      if (!isBuiltIn) {
        const existing = await loadCustomCallSites(root);
        await saveCustomCallSites([...existing, originPattern], root);
        const synced = await syncCustomCallSiteContentScripts(root);
        if (!synced.ok) {
          return {
            ok: false,
            granted: true,
            origin: originPattern,
            hostLabel,
            isBuiltIn,
            standalone: false,
            error: synced.error || "Failed to register custom call-site scripts.",
          };
        }
      }
      return {
        ok: true,
        granted: true,
        origin: originPattern,
        hostLabel,
        isBuiltIn,
        standalone: false,
      };
    })
    .catch((err) => {
      const msg = err && typeof err === "object" && "message" in err
        ? String(err.message)
        : "Host permission request failed.";
      return {
        ok: false,
        granted: false,
        origin: originPattern,
        hostLabel,
        isBuiltIn,
        standalone: false,
        error: msg,
      };
    });
}

/**
 * Removes a custom call-site origin from `storage.local`, re-syncs dynamic content scripts,
 * and revokes its host permission unless it matches the active LLM endpoint.
 *
 * @param {unknown} originPattern
 * @param {any} [root=globalThis]
 * @returns {Promise<RemoveCustomCallSiteResult>}
 */
export async function removeCustomCallSite(originPattern, root = globalThis) {
  const norm = normalizeCallSiteOriginPattern(originPattern);
  if (!norm.ok) {
    return {
      ok: false,
      permissionRemoved: false,
      origins: await loadCustomCallSites(root),
      error: norm.error,
    };
  }
  const target = norm.originPattern;
  const existing = await loadCustomCallSites(root);
  const next = existing.filter((origin) => origin !== target);
  await saveCustomCallSites(next, root);
  await syncCustomCallSiteContentScripts(root);

  let llmOrigin = "";
  const llmConfig = await loadLlmConfig(root);
  if (llmConfig.endpointUrl) {
    const llmNorm = normalizeLlmOriginPattern(llmConfig.endpointUrl);
    if (llmNorm.ok) llmOrigin = llmNorm.originPattern;
  } else if (llmConfig.apiKey && Object.hasOwn(DEFAULT_LLM_ORIGINS, llmConfig.provider)) {
    llmOrigin = /** @type {Record<string, string>} */ (DEFAULT_LLM_ORIGINS)[llmConfig.provider];
  }

  let permissionRemoved = false;
  const api = getWebExtApi(root);
  if (
    target !== llmOrigin &&
    !isBuiltInCallSiteOrigin(target) &&
    api?.permissions &&
    typeof api.permissions.remove === "function"
  ) {
    try {
      permissionRemoved = Boolean(await api.permissions.remove({ origins: [target] }));
    } catch {
      permissionRemoved = false;
    }
  }

  return {
    ok: true,
    origin: target,
    permissionRemoved,
    origins: next,
  };
}
