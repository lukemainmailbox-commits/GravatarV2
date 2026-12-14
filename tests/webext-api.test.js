import assert from "node:assert/strict";
import {
  AVATAR_STORAGE_KEY,
  getWebExtApi,
  loadStoredAvatarSettings,
  openExtensionOptions,
  queryActiveTabStatus,
  saveStoredAvatarSettings,
  subscribeAvatarSettingsChanges,
  updateExtensionBadge,
} from "../src/extension/webext-api.js";
import { DEFAULT_AVATAR_SETTINGS } from "../src/avatar-settings.js";

Deno.test("getWebExtApi prefers browser.* (Safari) over chrome.* (Chromium)", () => {
  const browserApi = { kind: "safari" };
  const chromeApi = { kind: "chrome" };
  assert.equal(getWebExtApi({ browser: browserApi, chrome: chromeApi }), browserApi);
  assert.equal(getWebExtApi({ chrome: chromeApi }), chromeApi);
  assert.equal(getWebExtApi({}), null);
});

Deno.test("loadStoredAvatarSettings and saveStoredAvatarSettings fall back from storage.sync -> storage.local -> localStorage", async () => {
  const localMem = new Map();
  const rootWithSyncFailure = {
    browser: {
      storage: {
        sync: {
          async get() {
            throw new Error("iCloud sync disabled");
          },
          async set() {
            throw new Error("iCloud sync disabled");
          },
        },
        local: {
          async get(key) {
            return localMem.has(key) ? { [key]: localMem.get(key) } : {};
          },
          async set(obj) {
            for (const [k, v] of Object.entries(obj)) localMem.set(k, v);
          },
        },
      },
    },
  };

  const saved = await saveStoredAvatarSettings({ shader: "singularity" }, rootWithSyncFailure);
  assert.equal(saved.shader, "singularity");
  assert.equal(localMem.get(AVATAR_STORAGE_KEY).shader, "singularity");

  const loaded = await loadStoredAvatarSettings(rootWithSyncFailure);
  assert.equal(loaded.shader, "singularity");

  // Standalone fallback to localStorage
  const lsMap = new Map();
  const standaloneRoot = {
    localStorage: {
      getItem: (k) => lsMap.get(k) ?? null,
      setItem: (k, v) => lsMap.set(k, v),
    },
  };
  await saveStoredAvatarSettings({ fps: 60 }, standaloneRoot);
  const loadedStandalone = await loadStoredAvatarSettings(standaloneRoot);
  assert.equal(loadedStandalone.fps, 60);

  const defaults = await loadStoredAvatarSettings({});
  assert.deepEqual(defaults, DEFAULT_AVATAR_SETTINGS);
});

Deno.test("updateExtensionBadge, subscribeAvatarSettingsChanges, openExtensionOptions, and queryActiveTabStatus handle Chrome/Safari/standalone safely", async () => {
  const badgeCalls = [];
  const listeners = [];
  let openedOptions = false;
  let fallbackOpened = "";

  const root = {
    browser: {
      action: {
        async setBadgeText(arg) {
          badgeCalls.push(["text", arg.text]);
        },
        async setBadgeBackgroundColor(arg) {
          badgeCalls.push(["color", arg.color]);
        },
      },
      storage: {
        onChanged: {
          addListener: (fn) => listeners.push(fn),
          removeListener: (fn) => {
            const idx = listeners.indexOf(fn);
            if (idx !== -1) listeners.splice(idx, 1);
          },
        },
      },
      runtime: {
        async openOptionsPage() {
          openedOptions = true;
        },
      },
      tabs: {
        async query() {
          return [{ id: 7 }];
        },
        async sendMessage(tabId, msg) {
          assert.equal(tabId, 7);
          assert.equal(msg.type, "GET_TAB_STATUS");
          return { ok: true, status: { shader: "voice", activeVideoSessions: 1 } };
        },
      },
    },
  };

  await updateExtensionBadge(true, root);
  await updateExtensionBadge(false, root);
  assert.deepEqual(badgeCalls, [
    ["text", "ON"],
    ["color", "#22d3ee"],
    ["text", ""],
  ]);

  const received = [];
  const unsub = subscribeAvatarSettingsChanges((next) => received.push(next.shader), root);
  listeners[0]({ [AVATAR_STORAGE_KEY]: { newValue: { shader: "singularity" } } });
  assert.deepEqual(received, ["singularity"]);
  unsub();
  assert.equal(listeners.length, 0);

  await openExtensionOptions("options.html", root);
  assert.equal(openedOptions, true);

  await openExtensionOptions("options.html", {
    open(url) {
      fallbackOpened = url;
    },
  });
  assert.equal(fallbackOpened, "options.html");

  const tabRes = await queryActiveTabStatus(root);
  assert.equal(tabRes.available, true);
  assert.equal(tabRes.status.activeVideoSessions, 1);
});
