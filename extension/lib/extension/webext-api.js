/**
 * @fileoverview Cross-browser WebExtension API adapter (`browser.*` / `chrome.*`)
 * with timestamp-reconciled `storage.sync` + `storage.local` -> `localStorage`
 * persistence for Chrome, Edge, Safari, and standalone preview tabs.
 * @module extension/webext-api
 */

import { DEFAULT_AVATAR_SETTINGS, sanitizeAvatarSettings } from "../avatar-settings.js";

/**
 * Storage key used across `chrome.storage` / `browser.storage` and `localStorage`.
 * @type {string}
 */
export const AVATAR_STORAGE_KEY = "shaderAvatarSettings";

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
          })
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
  const hasHash = typeof fallbackUrl === "string" && fallbackUrl.includes("#");
  const resolvedUrl = api?.runtime && typeof api.runtime.getURL === "function"
    ? api.runtime.getURL(fallbackUrl)
    : fallbackUrl;

  if (hasHash) {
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
 * @returns {Promise<{ available: boolean, injected: boolean, reason: string, status: any, tabUrl: string }>}
 */
export async function queryActiveTabStatus(root = globalThis) {
  const api = getWebExtApi(root);
  if (!api?.tabs || typeof api.tabs.query !== "function" || typeof api.tabs.sendMessage !== "function") {
    return { available: false, injected: false, reason: "standalone", status: null, tabUrl: "" };
  }
  try {
    const tabs = await api.tabs.query({ active: true, currentWindow: true });
    const tab = tabs?.[0];
    const tabUrl = typeof tab?.url === "string" ? tab.url : "";
    if (!tab?.id) {
      return { available: false, injected: false, reason: "no-tab", status: null, tabUrl };
    }

    if (api.webNavigation && typeof api.webNavigation.getAllFrames === "function") {
      try {
        const frames = await api.webNavigation.getAllFrames({ tabId: tab.id });
        if (Array.isArray(frames) && frames.length > 0) {
          const settled = await Promise.allSettled(
            frames.map((f) => api.tabs.sendMessage(tab.id, { type: "GET_TAB_STATUS" }, { frameId: f.frameId }))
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
            return { available: true, injected: true, reason: "ok", status: bestStatus, tabUrl };
          }
        }
      } catch {
        // Fall through to single-tab sendMessage
      }
    }

    const resp = await api.tabs.sendMessage(tab.id, { type: "GET_TAB_STATUS" });
    return {
      available: true,
      injected: true,
      reason: "ok",
      status: resp?.status ?? null,
      tabUrl,
    };
  } catch {
    return { available: false, injected: false, reason: "not-injected", status: null, tabUrl: "" };
  }
}
