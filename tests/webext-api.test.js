import assert from "node:assert/strict";
import {
  AVATAR_STORAGE_KEY,
  CALL_SITE_ORIGINS,
  clearLlmApiKey,
  CUSTOM_CALL_SITES_STORAGE_KEY,
  CUSTOM_GEN_STATE_KEY,
  CUSTOM_ISOLATED_SCRIPT_ID,
  CUSTOM_MAIN_SCRIPT_ID,
  enableCustomCallSite,
  getWebExtApi,
  hasCallSiteHostPermission,
  hasLlmHostPermission,
  isBuiltInCallSiteOrigin,
  LLM_CONFIG_STORAGE_KEY,
  loadCustomCallSites,
  loadCustomGenState,
  loadCustomShaderRecord,
  loadLlmConfig,
  loadStoredAvatarSettings,
  normalizeCallSiteOriginPattern,
  normalizeLlmOriginPattern,
  openExtensionOptions,
  queryActiveTabStatus,
  removeCustomCallSite,
  requestCallSiteHostPermissions,
  requestLlmHostPermission,
  sanitizeCustomCallSites,
  sanitizeCustomGenState,
  sanitizeLlmConfig,
  saveCustomCallSites,
  saveCustomGenState,
  saveCustomShaderRecord,
  saveLlmConfig,
  saveStoredAvatarSettings,
  subscribeAvatarSettingsChanges,
  syncCustomCallSiteContentScripts,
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

Deno.test("openExtensionOptions routes non-default pages like popup.html?standalone=1 to tabs.create instead of openOptionsPage", async () => {
  const createdTabs = [];
  let openOptionsCalls = 0;
  const root = {
    browser: {
      runtime: {
        getURL: (p) => `chrome-extension://test/${p}`,
        async openOptionsPage() {
          openOptionsCalls++;
        },
      },
      tabs: {
        async create(opts) {
          createdTabs.push(opts.url);
        },
      },
    },
  };

  await openExtensionOptions("popup.html?standalone=1", root);
  await openExtensionOptions("popup.html?standalone=1#tab-audio", root);
  assert.deepEqual(createdTabs, [
    "chrome-extension://test/popup.html?standalone=1",
    "chrome-extension://test/popup.html?standalone=1#tab-audio",
  ]);
  assert.equal(openOptionsCalls, 0);

  await openExtensionOptions("options.html", root);
  assert.equal(openOptionsCalls, 1);

  const openedFallback = [];
  await openExtensionOptions("popup.html?standalone=1", {
    open(url) {
      openedFallback.push(url);
    },
  });
  assert.deepEqual(openedFallback, ["popup.html?standalone=1"]);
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
  localMem.set(AVATAR_STORAGE_KEY, {
    ...DEFAULT_AVATAR_SETTINGS,
    shader: "singularity",
    _updatedAt: 150,
  });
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
  assert.equal(uninjectedRes.tabUrl, "chrome://extensions");
  assert.equal(uninjectedRes.tabId, 12);

  // 2. Multi-frame aggregation prefers active call frame over idle top frame
  const multiFrameRoot = {
    chrome: {
      tabs: {
        async query() {
          return [{ id: 15, url: "https://meet.google.com/abc" }];
        },
        async sendMessage(_tabId, _msg, opts) {
          if (opts?.frameId === 0) {
            return {
              ok: true,
              status: {
                installed: true,
                enabled: true,
                shader: "voice",
                activeVideoSessions: 0,
                activeAudioPipelines: 0,
              },
            };
          }
          if (opts?.frameId === 2) {
            return {
              ok: true,
              status: {
                installed: true,
                enabled: true,
                shader: "singularity",
                activeVideoSessions: 1,
                activeAudioPipelines: 1,
              },
            };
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
  assert.equal(multiRes.tabUrl, "https://meet.google.com/abc");
  assert.equal(multiRes.tabId, 15);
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

Deno.test("custom GLSL and LLM credentials stay strictly in storage.local (never storage.sync) and genState prefers storage.session", async () => {
  const syncWrites = [];
  const localMem = new Map();
  const sessionMem = new Map();

  const root = {
    chrome: {
      storage: {
        sync: {
          async set(obj) {
            syncWrites.push(obj);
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
        session: {
          async get(key) {
            return sessionMem.has(key) ? { [key]: sessionMem.get(key) } : {};
          },
          async set(obj) {
            for (const [k, v] of Object.entries(obj)) sessionMem.set(k, v);
          },
        },
      },
    },
  };

  await saveCustomShaderRecord(
    {
      glsl:
        "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(1.0);}",
      prompt: "Fox",
      status: "ready",
    },
    root,
  );
  await saveLlmConfig({
    provider: "openai",
    endpointUrl: "https://api.openai.com/v1",
    model: "gpt-6-luna",
    apiKey: "sk-secret",
  }, root);
  assert.equal(
    syncWrites.length,
    0,
    "Custom GLSL and LLM API keys must never be written to storage.sync",
  );
  assert.equal(localMem.get(LLM_CONFIG_STORAGE_KEY).apiKey, "sk-secret");
  assert.equal((await loadCustomShaderRecord(root)).prompt, "Fox");
  assert.equal((await loadLlmConfig(root)).apiKey, "sk-secret");

  await clearLlmApiKey(root);
  assert.equal((await loadLlmConfig(root)).apiKey, "");

  await saveCustomGenState({ status: "generating", requestId: "req-1", prompt: "Fox" }, root);
  assert.equal(sessionMem.get(CUSTOM_GEN_STATE_KEY).status, "generating");
  assert.equal((await loadCustomGenState(root)).requestId, "req-1");

  const refining = sanitizeCustomGenState({
    status: "refining",
    requestId: "req-2",
    prompt: "Fox",
  });
  assert.equal(refining.status, "refining");
  assert.equal(refining.requestId, "req-2");

  const sleeping = sanitizeCustomGenState({
    status: "sleeping",
    requestId: "req-sleep",
    prompt: "Fox",
  });
  assert.equal(sleeping.status, "sleeping");
  assert.equal(sleeping.requestId, "req-sleep");

  await saveCustomGenState({ status: "sleeping", requestId: "req-sleep", prompt: "Fox" }, root);
  assert.equal(sessionMem.get(CUSTOM_GEN_STATE_KEY).status, "sleeping");
  assert.equal((await loadCustomGenState(root)).status, "sleeping");
  assert.equal((await loadCustomGenState(root)).requestId, "req-sleep");

  // Local storage fallback preserves "sleeping" when storage.session is absent
  const localOnlyMem = new Map();
  const localOnlyRoot = {
    chrome: {
      storage: {
        local: {
          async get(key) {
            return localOnlyMem.has(key) ? { [key]: localOnlyMem.get(key) } : {};
          },
          async set(obj) {
            for (const [k, v] of Object.entries(obj)) localOnlyMem.set(k, v);
          },
        },
      },
    },
  };
  await saveCustomGenState(
    { status: "sleeping", requestId: "req-sleep-local", prompt: "Fox" },
    localOnlyRoot,
  );
  assert.equal(localOnlyMem.get(CUSTOM_GEN_STATE_KEY).status, "sleeping");
  assert.equal((await loadCustomGenState(localOnlyRoot)).status, "sleeping");
  assert.equal((await loadCustomGenState(localOnlyRoot)).requestId, "req-sleep-local");

  assert.equal(sanitizeCustomGenState({ status: "unknown" }).status, "idle");
});

Deno.test("normalizeLlmOriginPattern, hasLlmHostPermission, and requestLlmHostPermission validate URLs and invoke permissions API", async () => {
  assert.deepEqual(normalizeLlmOriginPattern("https://api.openai.com/v1/chat/completions"), {
    ok: true,
    originPattern: "https://api.openai.com/*",
  });
  assert.deepEqual(normalizeLlmOriginPattern("http://localhost:11434/v1"), {
    ok: true,
    originPattern: "http://localhost:11434/*",
  });
  assert.equal(normalizeLlmOriginPattern("http://example.com/v1").ok, false);

  let grantedOrigin = "";
  const root = {
    chrome: {
      permissions: {
        async contains({ origins }) {
          return origins[0] === grantedOrigin;
        },
        async request({ origins }) {
          grantedOrigin = origins[0];
          return true;
        },
      },
    },
  };

  const before = await hasLlmHostPermission("https://api.openai.com/v1", root);
  assert.equal(before.granted, false);
  const req = await requestLlmHostPermission("https://api.openai.com/v1", root);
  assert.equal(req.ok, true);
  assert.equal(req.granted, true);
  const after = await hasLlmHostPermission("https://api.openai.com/v1", root);
  assert.equal(after.granted, true);
});

Deno.test("requestLlmHostPermission and requestCallSiteHostPermissions invoke permissions.request synchronously and handle denied/rejected outcomes", async () => {
  // Synchronous invocation before first microtask yields
  let llmReqCalls = 0;
  const llmRoot = {
    browser: {
      permissions: {
        request({ origins }) {
          llmReqCalls++;
          assert.deepEqual(origins, ["https://api.openai.com/*"]);
          return Promise.resolve(true);
        },
      },
    },
  };
  const llmPromise = requestLlmHostPermission("https://api.openai.com/v1", llmRoot);
  assert.equal(llmReqCalls, 1, "permissions.request must be called synchronously before awaiting");
  const llmRes = await llmPromise;
  assert.equal(llmRes.ok, true);
  assert.equal(llmRes.granted, true);

  // requestCallSiteHostPermissions happy path & synchronous invocation
  let siteReqCalls = 0;
  let requestedOrigins = null;
  const siteRoot = {
    browser: {
      permissions: {
        request({ origins }) {
          siteReqCalls++;
          requestedOrigins = origins;
          return Promise.resolve(true);
        },
      },
    },
  };
  const sitePromise = requestCallSiteHostPermissions(siteRoot);
  assert.equal(
    siteReqCalls,
    1,
    "requestCallSiteHostPermissions must invoke permissions.request synchronously",
  );
  assert.deepEqual(requestedOrigins, [...CALL_SITE_ORIGINS]);
  assert.deepEqual(await sitePromise, {
    ok: true,
    granted: true,
    origins: [...CALL_SITE_ORIGINS],
    standalone: false,
  });

  // Standalone fallback when permissions API is absent
  assert.deepEqual(await requestCallSiteHostPermissions({}), {
    ok: true,
    granted: true,
    origins: [...CALL_SITE_ORIGINS],
    standalone: true,
  });

  // Sad paths: denied (false) and rejected promise
  const deniedRoot = {
    browser: {
      permissions: {
        async request() {
          return false;
        },
      },
    },
  };
  const deniedLlm = await requestLlmHostPermission("https://api.openai.com/v1", deniedRoot);
  assert.equal(deniedLlm.ok, false);
  assert.equal(deniedLlm.granted, false);
  assert.match(deniedLlm.error ?? "", /denied/i);

  const deniedSite = await requestCallSiteHostPermissions(deniedRoot);
  assert.equal(deniedSite.ok, false);
  assert.equal(deniedSite.granted, false);
  assert.match(deniedSite.error ?? "", /not granted/i);

  const rejectingRoot = {
    browser: {
      permissions: {
        async request() {
          throw new Error("permissions.request may only be called from a user input handler");
        },
      },
    },
  };
  const rejectedLlm = await requestLlmHostPermission("https://api.openai.com/v1", rejectingRoot);
  assert.equal(rejectedLlm.ok, false);
  assert.equal(rejectedLlm.granted, false);
  assert.match(rejectedLlm.error ?? "", /user input handler/i);

  const rejectedSite = await requestCallSiteHostPermissions(rejectingRoot);
  assert.equal(rejectedSite.ok, false);
  assert.equal(rejectedSite.granted, false);
  assert.match(rejectedSite.error ?? "", /user input handler/i);
});

Deno.test("sanitizeLlmConfig migrates retired model IDs while preserving active, custom, and empty overrides", () => {
  for (
    const retired of [
      "gemini-2.5-flash",
      "gemini-2.0-flash",
      "gemini-1.5-flash",
      "gemini-1.5-pro",
      "models/gemini-2.5-flash",
    ]
  ) {
    assert.equal(
      sanitizeLlmConfig({ provider: "gemini", model: retired }).model,
      "gemini-3.5-flash-lite",
    );
  }
  assert.equal(
    sanitizeLlmConfig({ provider: "gemini", model: "gemini-4-hydrogen" }).model,
    "gemini-4-hydrogen",
  );
  assert.equal(
    sanitizeLlmConfig({ provider: "gemini", model: "gemini-3.5-flash-lite" }).model,
    "gemini-3.5-flash-lite",
  );
  assert.equal(
    sanitizeLlmConfig({ provider: "gemini", model: "gemini-3.8-flash" }).model,
    "gemini-3.8-flash",
  );
  assert.equal(
    sanitizeLlmConfig({ provider: "gemini", model: "models/gemini-4-hydrogen" }).model,
    "gemini-4-hydrogen",
  );
  assert.equal(sanitizeLlmConfig({ provider: "gemini", model: "" }).model, "");

  assert.equal(sanitizeLlmConfig({ provider: "openai", model: "gpt-4o-mini" }).model, "gpt-6-luna");
  assert.equal(sanitizeLlmConfig({ provider: "openai", model: "" }).model, "");

  for (
    const retired of [
      "claude-3-5-sonnet-latest",
      "claude-3-5-sonnet-20241022",
      "claude-3-5-sonnet-20240620",
    ]
  ) {
    assert.equal(
      sanitizeLlmConfig({ provider: "anthropic", model: retired }).model,
      "claude-haiku-5-5",
    );
  }
  assert.equal(
    sanitizeLlmConfig({ provider: "anthropic", model: "claude-sonnet-5-6" }).model,
    "claude-sonnet-5-6",
  );
  assert.equal(sanitizeLlmConfig({ provider: "anthropic", model: "" }).model, "");

  assert.equal(sanitizeLlmConfig({ provider: "custom", model: "llama3.1" }).model, "llama3.1");
  assert.equal(
    sanitizeLlmConfig({ provider: "custom", model: "my-fine-tune" }).model,
    "my-fine-tune",
  );
  assert.equal(sanitizeLlmConfig({ provider: "custom", model: "" }).model, "");
});

Deno.test("CALL_SITE_ORIGINS matches the 13 explicit built-in call-site patterns", () => {
  assert.deepEqual([...CALL_SITE_ORIGINS], [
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
});

Deno.test("normalizeCallSiteOriginPattern, isBuiltInCallSiteOrigin, and sanitizeCustomCallSites validate, match wildcards, deduplicate, and cap at 50", () => {
  assert.deepEqual(
    normalizeCallSiteOriginPattern("https://calls.example.com/room/123?foo=bar#hash"),
    { ok: true, originPattern: "https://calls.example.com/*", hostLabel: "calls.example.com" },
  );
  assert.deepEqual(normalizeCallSiteOriginPattern("http://localhost:3000/call"), {
    ok: true,
    originPattern: "http://localhost:3000/*",
    hostLabel: "localhost:3000",
  });
  assert.deepEqual(normalizeCallSiteOriginPattern("http://127.0.0.1:8080/meeting"), {
    ok: true,
    originPattern: "http://127.0.0.1:8080/*",
    hostLabel: "127.0.0.1:8080",
  });

  for (
    const invalid of [
      "",
      "   ",
      null,
      "not-a-url",
      "http://example.com/call",
      "https://*/*",
      "https://*.example.com/*",
      "chrome://extensions",
      "chrome-extension://abcdef/popup.html",
      "moz-extension://abcdef/popup.html",
      "edge://settings",
      "about:blank",
      "file:///tmp/index.html",
      "data:text/html,hi",
      "https://chromewebstore.google.com/detail/xyz",
      "https://chrome.google.com/webstore/detail/xyz",
      "https://addons.mozilla.org/en-US/firefox/",
    ]
  ) {
    assert.equal(
      normalizeCallSiteOriginPattern(invalid).ok,
      false,
      `Expected ${String(invalid)} to be rejected`,
    );
  }

  assert.equal(isBuiltInCallSiteOrigin("https://meet.google.com/*"), true);
  assert.equal(isBuiltInCallSiteOrigin("https://us02web.zoom.us/*"), true);
  assert.equal(isBuiltInCallSiteOrigin("https://zoom.us/*"), true);
  assert.equal(isBuiltInCallSiteOrigin("https://ptb.discord.com/*"), true);
  assert.equal(isBuiltInCallSiteOrigin("http://localhost:3000/*"), true);
  assert.equal(isBuiltInCallSiteOrigin("http://127.0.0.1:8080/*"), true);
  assert.equal(isBuiltInCallSiteOrigin("https://calls.example.com/*"), false);
  assert.equal(isBuiltInCallSiteOrigin("https://notzoom.us/*"), false);
  assert.equal(isBuiltInCallSiteOrigin("invalid"), false);

  const many = Array.from({ length: 65 }, (_, i) => `https://site${i}.example.com/room`);
  const sanitized = sanitizeCustomCallSites([
    "https://meet.google.com/abc",
    "https://us02web.zoom.us/j/123",
    "https://calls.example.com/a",
    "https://calls.example.com/b?x=1",
    "chrome://extensions",
    ...many,
  ]);
  assert.equal(sanitized.length, 50);
  assert.equal(sanitized[0], "https://calls.example.com/*");
  assert.equal(sanitized.includes("https://meet.google.com/*"), false);
  assert.equal(sanitized.includes("https://us02web.zoom.us/*"), false);
  assert.equal(new Set(sanitized).size, 50);
});

Deno.test("custom call-site storage stays in storage.local and syncCustomCallSiteContentScripts prunes revoked grants and falls back when world MAIN throws", async () => {
  const localMem = new Map();
  const syncWrites = [];
  const granted = new Set(["https://calls.example.com/*", "https://team.example.org/*"]);
  const registered = new Map();
  const unregisteredCalls = [];
  let throwMainWorld = false;

  const root = {
    browser: {
      storage: {
        local: {
          async get(k) {
            return localMem.has(k) ? { [k]: localMem.get(k) } : {};
          },
          async set(obj) {
            for (const [k, v] of Object.entries(obj)) localMem.set(k, v);
          },
        },
        sync: {
          async set(obj) {
            syncWrites.push(obj);
          },
        },
      },
      permissions: {
        async contains({ origins }) {
          return origins.every((o) => granted.has(o));
        },
      },
      scripting: {
        async getRegisteredContentScripts() {
          return [...registered.values()];
        },
        async unregisterContentScripts({ ids }) {
          unregisteredCalls.push([...ids]);
          for (const id of ids) registered.delete(id);
        },
        async registerContentScripts(scripts) {
          for (const s of scripts) {
            if (throwMainWorld && s.world === "MAIN") {
              throw new Error("world MAIN not supported");
            }
            registered.set(s.id, s);
          }
        },
      },
    },
  };

  const saved = await saveCustomCallSites([
    "https://calls.example.com/room",
    "https://revoked.example.net/",
    "https://meet.google.com/abc",
  ], root);
  assert.deepEqual(saved, ["https://calls.example.com/*", "https://revoked.example.net/*"]);
  assert.equal(syncWrites.length, 0, "Custom call sites must never write to storage.sync");
  assert.deepEqual(await loadCustomCallSites(root), saved);

  const synced = await syncCustomCallSiteContentScripts(root);
  assert.equal(synced.ok, true);
  assert.deepEqual(synced.origins, ["https://calls.example.com/*"]);
  assert.deepEqual(localMem.get(CUSTOM_CALL_SITES_STORAGE_KEY), ["https://calls.example.com/*"]);
  assert.deepEqual(registered.get(CUSTOM_MAIN_SCRIPT_ID), {
    id: CUSTOM_MAIN_SCRIPT_ID,
    matches: ["https://calls.example.com/*"],
    js: ["page-bridge.js"],
    world: "MAIN",
    runAt: "document_start",
    allFrames: true,
    persistAcrossSessions: true,
  });
  assert.deepEqual(registered.get(CUSTOM_ISOLATED_SCRIPT_ID), {
    id: CUSTOM_ISOLATED_SCRIPT_ID,
    matches: ["https://calls.example.com/*"],
    js: ["content-script.js"],
    world: "ISOLATED",
    runAt: "document_start",
    allFrames: true,
    persistAcrossSessions: true,
  });

  // Safari 16.4 fallback: MAIN throws -> ISOLATED still registered
  throwMainWorld = true;
  const fallbackRes = await syncCustomCallSiteContentScripts(root);
  assert.equal(fallbackRes.ok, true);
  assert.equal(registered.has(CUSTOM_MAIN_SCRIPT_ID), false);
  assert.equal(registered.has(CUSTOM_ISOLATED_SCRIPT_ID), true);

  // Zero remaining origins unregisters both IDs
  throwMainWorld = false;
  granted.clear();
  const emptyRes = await syncCustomCallSiteContentScripts(root);
  assert.equal(emptyRes.ok, true);
  assert.deepEqual(emptyRes.origins, []);
  assert.equal(registered.size, 0);
  assert.ok(unregisteredCalls.length >= 1);
});

Deno.test("hasCallSiteHostPermission, enableCustomCallSite (synchronous), and removeCustomCallSite (LLM-safe) handle happy and sad paths", async () => {
  const localMem = new Map();
  const granted = new Set();
  const removedPermissions = [];
  let reqCalls = 0;

  const root = {
    browser: {
      storage: {
        local: {
          async get(k) {
            return localMem.has(k) ? { [k]: localMem.get(k) } : {};
          },
          async set(obj) {
            for (const [k, v] of Object.entries(obj)) localMem.set(k, v);
          },
        },
      },
      permissions: {
        async contains({ origins }) {
          return origins.every((o) => granted.has(o));
        },
        request({ origins }) {
          reqCalls++;
          for (const o of origins) granted.add(o);
          return Promise.resolve(true);
        },
        async remove({ origins }) {
          removedPermissions.push([...origins]);
          for (const o of origins) granted.delete(o);
          return true;
        },
      },
      scripting: {
        async getRegisteredContentScripts() {
          return [];
        },
        async unregisterContentScripts() {},
        async registerContentScripts() {},
      },
    },
  };

  assert.equal(
    (await hasCallSiteHostPermission("https://calls.example.com/room", root)).granted,
    false,
  );
  assert.equal((await hasCallSiteHostPermission("chrome://extensions", root)).ok, false);
  assert.equal(
    (await hasCallSiteHostPermission("https://calls.example.com/*", {})).standalone,
    true,
  );

  // Synchronous request before any await
  const enablePromise = enableCustomCallSite("https://calls.example.com/room/42", root);
  assert.equal(reqCalls, 1, "enableCustomCallSite must call permissions.request synchronously");
  const enableRes = await enablePromise;
  assert.equal(enableRes.ok, true);
  assert.equal(enableRes.granted, true);
  assert.equal(enableRes.isBuiltIn, false);
  assert.equal(enableRes.origin, "https://calls.example.com/*");
  assert.equal(enableRes.hostLabel, "calls.example.com");
  assert.deepEqual(localMem.get(CUSTOM_CALL_SITES_STORAGE_KEY), ["https://calls.example.com/*"]);
  assert.equal(
    (await hasCallSiteHostPermission("https://calls.example.com/*", root)).granted,
    true,
  );

  // Built-in site does not enter custom storage
  const builtInRes = await enableCustomCallSite("https://meet.google.com/abc", root);
  assert.equal(builtInRes.ok, true);
  assert.equal(builtInRes.isBuiltIn, true);
  assert.deepEqual(localMem.get(CUSTOM_CALL_SITES_STORAGE_KEY), ["https://calls.example.com/*"]);

  // Standalone fallback
  const standaloneRes = await enableCustomCallSite("https://calls.example.com", {});
  assert.equal(standaloneRes.ok, true);
  assert.equal(standaloneRes.standalone, true);

  // Remove non-LLM origin -> revokes host permission
  const removeNonLlm = await removeCustomCallSite("https://calls.example.com/*", root);
  assert.equal(removeNonLlm.ok, true);
  assert.equal(removeNonLlm.permissionRemoved, true);
  assert.deepEqual(removedPermissions, [["https://calls.example.com/*"]]);
  assert.deepEqual(localMem.get(CUSTOM_CALL_SITES_STORAGE_KEY), []);

  // Remove origin shared with active LLM endpoint -> preserves permission
  await enableCustomCallSite("https://proxy.example.com/meet", root);
  await saveLlmConfig({
    provider: "custom",
    endpointUrl: "https://proxy.example.com/v1/chat/completions",
    model: "qwen2.5-coder",
    apiKey: "sk-x",
  }, root);
  removedPermissions.length = 0;
  const removeShared = await removeCustomCallSite("https://proxy.example.com/*", root);
  assert.equal(removeShared.ok, true);
  assert.equal(removeShared.permissionRemoved, false);
  assert.deepEqual(removedPermissions, []);
  assert.deepEqual(localMem.get(CUSTOM_CALL_SITES_STORAGE_KEY), []);

  // Denied and rejected enableCustomCallSite
  const deniedRes = await enableCustomCallSite("https://denied.example.com", {
    browser: {
      permissions: {
        request: async () => false,
      },
    },
  });
  assert.equal(deniedRes.ok, false);
  assert.equal(deniedRes.granted, false);
  assert.match(deniedRes.error ?? "", /denied/i);

  const rejectedRes = await enableCustomCallSite("https://err.example.com", {
    browser: {
      permissions: {
        request: async () => {
          throw new Error("user gesture required");
        },
      },
    },
  });
  assert.equal(rejectedRes.ok, false);
  assert.equal(rejectedRes.granted, false);
  assert.match(rejectedRes.error ?? "", /user gesture required/i);

  // Invalid URL skips request
  let invalidReqCalls = 0;
  const invalidRes = await enableCustomCallSite("chrome://settings", {
    browser: {
      permissions: {
        request() {
          invalidReqCalls++;
          return Promise.resolve(true);
        },
      },
    },
  });
  assert.equal(invalidRes.ok, false);
  assert.equal(invalidReqCalls, 0);
});
