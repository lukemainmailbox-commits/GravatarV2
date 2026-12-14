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

Deno.test("saveStoredAvatarSettings reconciles storage.sync quota failure with storage.local using updatedAt timestamps", async () => {
  const syncMem = new Map([
    [AVATAR_STORAGE_KEY, { ...DEFAULT_AVATAR_SETTINGS, shader: "voice", _updatedAt: 100 }],
  ]);
  const localMem = new Map();
  let allowSyncWrite = false;

  const root = {
    chrome: {
      storage: {
        sync: {
          async get(key) {
            return syncMem.has(key) ? { [key]: syncMem.get(key) } : {};
          },
          async set(obj) {
            if (!allowSyncWrite) {
              throw new Error("This request exceeds the MAX_WRITE_OPERATIONS_PER_MINUTE quota.");
            }
            for (const [k, v] of Object.entries(obj)) syncMem.set(k, v);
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

  // Quota error on sync forces write into storage.local while sync still holds stale _updatedAt: 100
  const saved = await saveStoredAvatarSettings({ shader: "singularity" }, root);
  assert.equal(saved.shader, "singularity");
  assert.equal(localMem.get(AVATAR_STORAGE_KEY).shader, "singularity");
  assert.ok(localMem.get(AVATAR_STORAGE_KEY)._updatedAt > 100);

  // Loading must pick the fresher storage.local snapshot over stale storage.sync
  const loaded = await loadStoredAvatarSettings(root);
  assert.equal(loaded.shader, "singularity");

  // Once sync succeeds later, newer sync snapshot wins over older local
  allowSyncWrite = true;
  await saveStoredAvatarSettings({ shader: "voice", fps: 60 }, root);
  localMem.set(AVATAR_STORAGE_KEY, { ...DEFAULT_AVATAR_SETTINGS, shader: "singularity", _updatedAt: 150 });
  const loadedAfterSync = await loadStoredAvatarSettings(root);
  assert.equal(loadedAfterSync.shader, "voice");
  assert.equal(loadedAfterSync.fps, 60);
});

Deno.test("loadStoredAvatarSettings chooses freshest snapshot across storage.sync and storage.local", async () => {
  const rootNewerSync = {
    browser: {
      storage: {
        sync: {
          async get() {
            return { [AVATAR_STORAGE_KEY]: { shader: "singularity", _updatedAt: 500 } };
          },
        },
        local: {
          async get() {
            return { [AVATAR_STORAGE_KEY]: { shader: "voice", _updatedAt: 300 } };
          },
        },
      },
    },
  };
  assert.equal((await loadStoredAvatarSettings(rootNewerSync)).shader, "singularity");

  const rootNewerLocal = {
    browser: {
      storage: {
        sync: {
          async get() {
            return { [AVATAR_STORAGE_KEY]: { shader: "voice", _updatedAt: 300 } };
          },
        },
        local: {
          async get() {
            return { [AVATAR_STORAGE_KEY]: { shader: "singularity", _updatedAt: 500 } };
          },
        },
      },
    },
  };
  assert.equal((await loadStoredAvatarSettings(rootNewerLocal)).shader, "singularity");
});

Deno.test("queryActiveTabStatus distinguishes uninjected tabs from idle injected tabs and aggregates multi-frame responses", async () => {
  // 1. Rejected tabs.sendMessage -> injected: false, available: false, reason: "not-injected"
  const uninjectedRoot = {
    chrome: {
      tabs: {
        async query() {
          return [{ id: 12, url: "chrome://extensions" }];
        },
        async sendMessage() {
          throw new Error("Could not establish connection. Receiving end does not exist.");
        },
      },
    },
  };
  const uninjectedRes = await queryActiveTabStatus(uninjectedRoot);
  assert.equal(uninjectedRes.available, false);
  assert.equal(uninjectedRes.injected, false);
  assert.equal(uninjectedRes.reason, "not-injected");
  assert.equal(uninjectedRes.status, null);

  // 2. Multi-frame aggregation prefers active call frame over idle top frame
  const multiFrameRoot = {
    chrome: {
      tabs: {
        async query() {
          return [{ id: 15, url: "https://meet.google.com/abc" }];
        },
        async sendMessage(_tabId, _msg, opts) {
          if (opts?.frameId === 0) {
            return { ok: true, status: { installed: true, enabled: true, shader: "voice", activeVideoSessions: 0, activeAudioPipelines: 0 } };
          }
          if (opts?.frameId === 2) {
            return { ok: true, status: { installed: true, enabled: true, shader: "singularity", activeVideoSessions: 1, activeAudioPipelines: 1 } };
          }
          throw new Error("No receiver in subframe 1");
        },
      },
      webNavigation: {
        async getAllFrames() {
          return [{ frameId: 0 }, { frameId: 1 }, { frameId: 2 }];
        },
      },
    },
  };
  const multiRes = await queryActiveTabStatus(multiFrameRoot);
  assert.equal(multiRes.available, true);
  assert.equal(multiRes.injected, true);
  assert.equal(multiRes.status?.activeVideoSessions, 1);
  assert.equal(multiRes.status?.shader, "singularity");
});

Deno.test("updateExtensionBadge sets dark text color (#0b0d12) on #22d3ee background for WCAG AA contrast", async () => {
  const calls = [];
  const root = {
    chrome: {
      action: {
        async setBadgeText(arg) {
          calls.push(["text", arg.text]);
        },
        async setBadgeBackgroundColor(arg) {
          calls.push(["bg", arg.color]);
        },
        async setBadgeTextColor(arg) {
          calls.push(["fg", arg.color]);
        },
      },
    },
  };

  await updateExtensionBadge(true, root);
  assert.deepEqual(calls, [
    ["text", "ON"],
    ["bg", "#22d3ee"],
    ["fg", "#0b0d12"],
  ]);
});
