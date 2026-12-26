import assert from "node:assert/strict";
import {
  auditExtensionForFirefox,
  createFirefoxManifest,
  DEFAULT_GECKO_ID,
  FIREFOX_EXTENSION_VERSION,
  FIREFOX_MAX_NAME_LENGTH,
  MIN_FIREFOX_VERSION,
} from "../scripts/build-firefox.js";
import { resetLlmRequestPacer } from "../extension/lib/llm/shader-llm-client.js";
import {
  CHARACTER_REFINEMENT_SYSTEM_PROMPT,
  CHARACTER_SHADER_SYSTEM_PROMPT,
  SCENE_REFINEMENT_SYSTEM_PROMPT,
  SCENE_SHADER_SYSTEM_PROMPT,
} from "../extension/lib/llm/shader-prompt.js";

const ROOT = new URL("../", import.meta.url);

async function sha256Hex(bytes) {
  const buf = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function readZipCentralDirectoryNames(zip) {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let eocdOffset = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  assert.ok(eocdOffset !== -1, "XPI archive is missing End of Central Directory record");

  const entryCount = view.getUint16(eocdOffset + 10, true);
  let offset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder();
  const names = [];

  for (let i = 0; i < entryCount; i++) {
    assert.equal(
      view.getUint32(offset, true),
      0x02014b50,
      `Invalid central directory signature at ${offset}`,
    );
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    names.push(decoder.decode(zip.subarray(offset + 46, offset + 46 + nameLen)));
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return names;
}

function makeMockElement(id, tag = "div", ownerDocument = null) {
  const listeners = new Map();
  const children = [];
  const attrs = new Map();
  return {
    id,
    tagName: tag.toUpperCase(),
    className: "",
    value: "",
    checked: false,
    hidden: false,
    focused: false,
    textContent: "",
    placeholder: "",
    files: [],
    style: {},
    children,
    ownerDocument,
    classList: {
      add() {},
      remove() {},
      toggle() {},
      contains: () => false,
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    getAttribute(k) {
      return attrs.get(k) ?? null;
    },
    addEventListener(type, fn) {
      const set = listeners.get(type) ?? new Set();
      set.add(fn);
      listeners.set(type, set);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(type, ev = {}) {
      const results = [];
      for (const fn of [...(listeners.get(type) ?? [])]) {
        results.push(fn({ type, target: this, preventDefault() {}, ...ev }));
      }
      return results;
    },
    focus() {
      this.focused = true;
    },
    click() {},
    appendChild(child) {
      children.push(child);
      return child;
    },
    replaceChildren(...nodes) {
      children.length = 0;
      children.push(...nodes);
    },
    remove() {},
  };
}

let importCounter = 0;

async function loadOptionsHarness({
  permissionResult = true,
  permissionError = null,
  permissionHandler = null,
  endpointUrl = "https://api.openai.com/v1/chat/completions",
  provider = "openai",
  model = "gpt-6-luna",
  apiKey = "sk-test",
  hash = "",
  runtimeSendMessage = async () => ({ ok: true, message: "OK" }),
} = {}) {
  const ids = [
    "options-error",
    "options-status",
    "grant-mic-btn",
    "grant-cam-btn",
    "grant-site-access-btn",
    "custom-site-input",
    "add-custom-site-btn",
    "custom-sites-status",
    "custom-sites-list",
    "options-enabled",
    "options-paused",
    "options-cam-enabled",
    "options-shader",
    "options-intercept-mode",
    "options-audio-mode",
    "open-preview-btn",
    "options-export-btn",
    "options-import-btn",
    "options-import-file",
    "options-reset-btn",
    "llm-provider",
    "llm-provider-guide",
    "llm-endpoint",
    "llm-model-select",
    "llm-model-custom-row",
    "llm-model",
    "llm-api-key",
    "llm-save-btn",
    "llm-test-btn",
    "llm-clear-key-btn",
    "llm-usage-status",
    "llm-rate-limit-banner",
    "llm-status",
  ];
  const mockDoc = {
    body: makeMockElement("body", "body"),
    getElementById: (id) => elements.get(id) ?? null,
    createElement: (tag) => makeMockElement(`created-${tag}`, tag, mockDoc),
    createTextNode: (text) => ({ nodeType: 3, textContent: String(text) }),
  };
  const elements = new Map(ids.map((id) => [id, makeMockElement(id, "div", mockDoc)]));

  const events = [];
  const grantedOrigins = new Set();
  const localMem = new Map();
  const syncMem = new Map();
  const sentMessages = [];
  const createdTabs = [];

  const mockBrowser = {
    permissions: {
      request(arg) {
        events.push(["permissions.request", arg.origins]);
        const req = permissionHandler
          ? permissionHandler(arg)
          : permissionError
          ? Promise.reject(permissionError)
          : Promise.resolve(permissionResult);
        return Promise.resolve(req).then((granted) => {
          if (granted && Array.isArray(arg?.origins)) {
            for (const origin of arg.origins) grantedOrigins.add(origin);
          }
          return granted;
        });
      },
      contains(arg) {
        events.push(["permissions.contains", arg.origins]);
        const origins = Array.isArray(arg?.origins) ? arg.origins : [];
        return Promise.resolve(
          origins.length > 0 && origins.every((o) => grantedOrigins.has(o)),
        );
      },
      remove(arg) {
        events.push(["permissions.remove", arg.origins]);
        if (Array.isArray(arg?.origins)) {
          for (const origin of arg.origins) grantedOrigins.delete(origin);
        }
        return Promise.resolve(true);
      },
    },
    scripting: {
      async getRegisteredContentScripts() {
        return [];
      },
      async unregisterContentScripts() {},
      async registerContentScripts() {},
    },
    storage: {
      local: {
        async get(k) {
          return localMem.has(k) ? { [k]: localMem.get(k) } : {};
        },
        async set(obj) {
          events.push(["storage.local.set", Object.keys(obj)]);
          for (const [k, v] of Object.entries(obj)) localMem.set(k, v);
        },
      },
      sync: {
        async get(k) {
          return syncMem.has(k) ? { [k]: syncMem.get(k) } : {};
        },
        async set(obj) {
          for (const [k, v] of Object.entries(obj)) syncMem.set(k, v);
        },
      },
      onChanged: {
        addListener() {},
        removeListener() {},
      },
    },
    tabs: {
      async create(opts) {
        createdTabs.push(opts.url);
      },
    },
    runtime: {
      getURL: (p) => `moz-extension://test/${p}`,
      async sendMessage(msg) {
        sentMessages.push(msg);
        return await runtimeSendMessage(msg);
      },
    },
  };

  const localStorageMem = new Map();
  const mockLocalStorage = {
    getItem: (k) => (localStorageMem.has(String(k)) ? localStorageMem.get(String(k)) : null),
    setItem: (k, v) => {
      localStorageMem.set(String(k), String(v));
    },
    removeItem: (k) => {
      localStorageMem.delete(String(k));
    },
    clear: () => {
      localStorageMem.clear();
    },
  };

  const prevDoc = Object.getOwnPropertyDescriptor(globalThis, "document");
  const prevWin = Object.getOwnPropertyDescriptor(globalThis, "window");
  const prevBrowser = Object.getOwnPropertyDescriptor(globalThis, "browser");
  const prevChrome = Object.getOwnPropertyDescriptor(globalThis, "chrome");
  const prevLocalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");

  Object.defineProperty(globalThis, "document", {
    value: mockDoc,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "window", {
    value: { location: { hash }, confirm: () => true },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "browser", {
    value: mockBrowser,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "chrome", {
    value: undefined,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "localStorage", {
    value: mockLocalStorage,
    configurable: true,
    writable: true,
  });

  const restore = () => {
    for (
      const [name, desc] of [
        ["document", prevDoc],
        ["window", prevWin],
        ["browser", prevBrowser],
        ["chrome", prevChrome],
        ["localStorage", prevLocalStorage],
      ]
    ) {
      if (desc) Object.defineProperty(globalThis, name, desc);
      else delete /** @type {any} */ (globalThis)[name];
    }
  };

  try {
    const url = new URL(`../extension/options.js?t=${++importCounter}`, import.meta.url).href;
    await import(url);
    await new Promise((r) => setTimeout(r, 0));
    elements.get("llm-provider").value = provider;
    elements.get("llm-endpoint").value = endpointUrl;
    elements.get("llm-model").value = model;
    elements.get("llm-api-key").value = apiKey;
    return { elements, events, localMem, syncMem, sentMessages, createdTabs, restore };
  } catch (err) {
    restore();
    throw err;
  }
}

async function flushMicrotasks(ticks = 6) {
  for (let i = 0; i < ticks; i++) {
    await new Promise((r) => setTimeout(r, 0));
  }
}

Deno.test("options.js invokes browser.permissions.request synchronously for Save, Test, and Grant Call Site Access", async () => {
  const h = await loadOptionsHarness({ permissionResult: true });
  try {
    // 1. Grant Call Site Access button
    h.events.length = 0;
    const siteClick = h.elements.get("grant-site-access-btn").dispatchEvent("click");
    assert.deepEqual(h.events[0], [
      "permissions.request",
      [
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
      ],
    ]);
    await Promise.all(siteClick);
    await flushMicrotasks();
    assert.match(h.elements.get("options-status").textContent, /Call site access granted/i);

    // 2. Save & Grant Host Access button (before any storage.local.set)
    h.events.length = 0;
    const saveClick = h.elements.get("llm-save-btn").dispatchEvent("click");
    assert.deepEqual(h.events[0], [
      "permissions.request",
      ["https://api.openai.com/*"],
    ]);
    await Promise.all(saveClick);
    await flushMicrotasks();
    assert.ok(h.events.some(([k]) => k === "storage.local.set"));
    assert.match(h.elements.get("llm-status").textContent, /host access granted/i);

    // 3. Test Connection button (no pre-check permissions.contains or storage.local.set)
    h.events.length = 0;
    const testClick = h.elements.get("llm-test-btn").dispatchEvent("click");
    assert.deepEqual(h.events[0], [
      "permissions.request",
      ["https://api.openai.com/*"],
    ]);
    assert.equal(h.events.some(([k]) => k === "permissions.contains"), false);
    await Promise.all(testClick);
    await flushMicrotasks();
    const testMsgs = h.sentMessages.filter((m) => m.type === "TEST_LLM_CONNECTION");
    assert.equal(testMsgs.length, 1);
    assert.equal(testMsgs[0].type, "TEST_LLM_CONNECTION");
  } finally {
    h.restore();
  }
});

Deno.test("options.js sad paths: denied Save saves config locally, denied Test skips TEST_LLM_CONNECTION, invalid URL skips permissions.request", async () => {
  // Denied Save & Test
  {
    const h = await loadOptionsHarness({ permissionResult: false });
    try {
      const saveClick = h.elements.get("llm-save-btn").dispatchEvent("click");
      await Promise.all(saveClick);
      await flushMicrotasks();
      assert.equal(h.localMem.get("shaderAvatarLlmConfig").apiKey, "sk-test");
      assert.match(h.elements.get("llm-status").textContent, /host access was not granted/i);
      assert.equal(h.elements.get("options-error").hidden, false);

      const testClick = h.elements.get("llm-test-btn").dispatchEvent("click");
      await Promise.all(testClick);
      await flushMicrotasks();
      assert.equal(
        h.sentMessages.filter((m) => m.type === "TEST_LLM_CONNECTION").length,
        0,
        "TEST_LLM_CONNECTION must not be sent when permission is denied",
      );
    } finally {
      h.restore();
    }
  }

  // Invalid endpoint URL (plain http non-localhost)
  {
    const h = await loadOptionsHarness({
      permissionResult: true,
      endpointUrl: "http://example.com/v1",
    });
    try {
      h.events.length = 0;
      const saveClick = h.elements.get("llm-save-btn").dispatchEvent("click");
      await Promise.all(saveClick);
      await flushMicrotasks();
      assert.equal(h.events.some(([k]) => k === "permissions.request"), false);
      assert.equal(h.elements.get("options-error").hidden, false);
      assert.match(h.elements.get("options-error").textContent, /https:\/\//i);
    } finally {
      h.restore();
    }
  }
});

Deno.test("options.js supports Sonic Horizon shader selection, #options-paused persistence, and Open Full-Tab Preview button", async () => {
  const h = await loadOptionsHarness();
  try {
    h.elements.get("options-paused").checked = true;
    await Promise.all(h.elements.get("options-paused").dispatchEvent("change"));
    await flushMicrotasks();
    assert.equal(h.syncMem.get("shaderAvatarSettings")?.paused, true);

    h.elements.get("options-shader").value = "horizon";
    await Promise.all(h.elements.get("options-shader").dispatchEvent("change"));
    await flushMicrotasks();
    assert.equal(h.syncMem.get("shaderAvatarSettings")?.shader, "horizon");

    await Promise.all(h.elements.get("open-preview-btn").dispatchEvent("click"));
    await flushMicrotasks();
    assert.deepEqual(h.createdTabs, ["moz-extension://test/popup.html?standalone=1"]);
  } finally {
    h.restore();
  }
});

async function loadBackgroundHarness({
  throwOnSessionSet = false,
  throwOnLocalGet = false,
  fetchImpl = null,
  omitPermissions = false,
  omitScripting = false,
  customSites = [],
  grantedOrigins = [],
  registerError = null,
  storedSettings = null,
} = {}) {
  let messageListener = null;
  const installedListeners = [];
  const startupListeners = [];
  const permissionRemovedListeners = [];
  const scriptingCalls = [];
  const genStateHistory = [];
  const sessionMem = new Map();
  const localMem = new Map([
    [
      "shaderAvatarLlmConfig",
      {
        provider: "openai",
        endpointUrl: "https://api.openai.com/v1/chat/completions",
        model: "gpt-6-luna",
        apiKey: "sk-test",
      },
    ],
    ["shaderAvatarCustomSites", customSites],
  ]);

  const storageObj = {
    local: {
      async get(key) {
        if (throwOnLocalGet) throw new Error("storage.local.get failed");
        return localMem.has(key) ? { [key]: localMem.get(key) } : {};
      },
      async set(obj) {
        if (obj && Object.hasOwn(obj, "shaderAvatarCustomGenState")) {
          genStateHistory.push(structuredClone(obj.shaderAvatarCustomGenState));
        }
        for (const [k, v] of Object.entries(obj)) localMem.set(k, v);
      },
    },
    sync: {
      async get(key) {
        if (storedSettings && (key === "shaderAvatarSettings" || key == null)) {
          return { shaderAvatarSettings: storedSettings };
        }
        return {};
      },
      async set() {},
    },
    onChanged: {
      addListener() {},
      removeListener() {},
    },
  };

  Object.defineProperty(storageObj, "session", {
    configurable: true,
    get() {
      if (throwOnSessionSet) {
        return {
          async get() {
            throw new Error("storage.session unavailable");
          },
          async set() {
            throw new Error("storage.session.set exploded");
          },
        };
      }
      return {
        async get(key) {
          return sessionMem.has(key) ? { [key]: sessionMem.get(key) } : {};
        },
        async set(obj) {
          if (obj && Object.hasOwn(obj, "shaderAvatarCustomGenState")) {
            genStateHistory.push(structuredClone(obj.shaderAvatarCustomGenState));
          }
          for (const [k, v] of Object.entries(obj)) sessionMem.set(k, v);
        },
      };
    },
  });

  const mockBrowser = {
    storage: storageObj,
    action: {
      async setBadgeText() {},
      async setBadgeBackgroundColor() {},
      async setBadgeTextColor() {},
    },
    ...(omitPermissions ? {} : {
      permissions: {
        async contains({ origins }) {
          return origins.every((o) => grantedOrigins.includes(o));
        },
        onRemoved: {
          addListener(fn) {
            permissionRemovedListeners.push(fn);
          },
        },
      },
    }),
    ...(omitScripting ? {} : {
      scripting: {
        async getRegisteredContentScripts() {
          scriptingCalls.push(["getRegisteredContentScripts"]);
          return [];
        },
        async unregisterContentScripts({ ids }) {
          scriptingCalls.push(["unregisterContentScripts", ids]);
        },
        async registerContentScripts(scripts) {
          scriptingCalls.push(["registerContentScripts", scripts]);
          if (registerError) throw registerError;
        },
      },
    }),
    runtime: {
      onInstalled: {
        addListener(fn) {
          installedListeners.push(fn);
        },
      },
      onStartup: {
        addListener(fn) {
          startupListeners.push(fn);
        },
      },
      onMessage: {
        addListener(fn) {
          messageListener = fn;
        },
      },
    },
  };

  const prevBrowser = Object.getOwnPropertyDescriptor(globalThis, "browser");
  const prevChrome = Object.getOwnPropertyDescriptor(globalThis, "chrome");
  const prevFetch = Object.getOwnPropertyDescriptor(globalThis, "fetch");

  Object.defineProperty(globalThis, "browser", {
    value: mockBrowser,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "chrome", {
    value: undefined,
    configurable: true,
    writable: true,
  });
  if (fetchImpl) {
    Object.defineProperty(globalThis, "fetch", {
      value: fetchImpl,
      configurable: true,
      writable: true,
    });
  }

  const restore = () => {
    for (
      const [name, desc] of [
        ["browser", prevBrowser],
        ["chrome", prevChrome],
        ["fetch", prevFetch],
      ]
    ) {
      if (desc) Object.defineProperty(globalThis, name, desc);
      else delete /** @type {any} */ (globalThis)[name];
    }
  };

  try {
    const url = new URL(`../extension/background.js?t=${++importCounter}`, import.meta.url).href;
    await import(url);
    assert.ok(
      typeof messageListener === "function",
      "background.js must register runtime.onMessage listener",
    );
    return {
      installedListeners,
      startupListeners,
      permissionRemovedListeners,
      scriptingCalls,
      genStateHistory,
      sessionMem,
      send(message) {
        return new Promise((resolve) => {
          const handled = messageListener(message, {}, (resp) => resolve({ handled, resp }));
          if (!handled) resolve({ handled: false, resp: undefined });
        });
      },
      restore,
    };
  } catch (err) {
    restore();
    throw err;
  }
}

Deno.test("background.js handles async messages safely and always invokes sendResponse on unexpected rejections", async () => {
  const validGlsl =
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(0.1,0.7,0.9,1.0);}";

  // Happy paths
  {
    const bg = await loadBackgroundHarness({
      fetchImpl: async () =>
        new Response(
          JSON.stringify({ choices: [{ message: { content: validGlsl } }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    });
    try {
      const unknown = await bg.send({ type: "UNKNOWN_TYPE" });
      assert.equal(unknown.handled, false);

      const gen = await bg.send({
        type: "GENERATE_CUSTOM_SHADER",
        requestId: "r-gen",
        prompt: "Orb",
      });
      assert.equal(gen.handled, true);
      assert.equal(gen.resp.ok, true);
      assert.equal(gen.resp.glsl, validGlsl);

      const rep = await bg.send({
        type: "REPAIR_CUSTOM_SHADER",
        requestId: "r-rep",
        prompt: "Orb",
        brokenGlsl: "broken",
        compilerError: "syntax error",
        attempt: 1,
      });
      assert.equal(rep.handled, true);
      assert.equal(rep.resp.ok, true);

      const cancel = await bg.send({ type: "CANCEL_CUSTOM_SHADER" });
      assert.equal(cancel.handled, true);
      assert.equal(cancel.resp.ok, true);

      const testConn = await bg.send({ type: "TEST_LLM_CONNECTION" });
      assert.equal(testConn.handled, true);
      assert.equal(testConn.resp.ok, true);
    } finally {
      bg.restore();
    }
  }

  // Sad paths: forced rejection inside storage.session and storage.local still calls sendResponse
  {
    const bg = await loadBackgroundHarness({
      throwOnSessionSet: true,
      throwOnLocalGet: true,
      fetchImpl: async () => {
        throw new Error("Network down");
      },
    });
    try {
      // Simulate throwing getter on local.get inside TEST_LLM_CONNECTION
      const prevBrowser = globalThis.browser;
      const origGetDesc = Object.getOwnPropertyDescriptor(prevBrowser.storage.local, "get");
      Object.defineProperty(prevBrowser.storage.local, "get", {
        configurable: true,
        get() {
          throw new Error("Sync throw in storage.local.get");
        },
      });
      const testConn = await bg.send({ type: "TEST_LLM_CONNECTION" });
      assert.equal(testConn.handled, true);
      assert.equal(testConn.resp.ok, false);
      assert.equal(testConn.resp.code, "INTERNAL");
      Object.defineProperty(prevBrowser.storage.local, "get", origGetDesc);

      // Cancel falls back to storage.local cleanly even when session throws
      const cancel = await bg.send({ type: "CANCEL_CUSTOM_SHADER" });
      assert.equal(cancel.handled, true);
      assert.equal(cancel.resp.ok, true);
    } finally {
      bg.restore();
    }
  }

  // Forced rejection on CANCEL_CUSTOM_SHADER when storage.local.set rejects after session fails
  {
    const bg = await loadBackgroundHarness({
      throwOnSessionSet: true,
    });
    try {
      globalThis.browser.storage.local.set = async () => {
        throw new Error("Disk full");
      };
      globalThis.browser.storage.local.get = async () => {
        throw new Error("Disk read error");
      };
      const gen = await bg.send({
        type: "GENERATE_CUSTOM_SHADER",
        requestId: "r-err",
        prompt: "Orb",
      });
      assert.equal(gen.handled, true);
      assert.equal(gen.resp.ok, false);
    } finally {
      bg.restore();
    }
  }
});

Deno.test("createFirefoxManifest transforms CWS manifest for Firefox 140+ without mutating input", () => {
  const chromeManifest = {
    manifest_version: 3,
    name: "GravatarV2: Real-time Video Avatar",
    short_name: "GravatarV2",
    description:
      "Audio-reactive shader avatars for Google Meet, Zoom, Slack, Microsoft Teams, and all WebRTC-compatible calls (100% local WebGL2).",
    version: "1.0.3",
    action: { default_title: "GravatarV2" },
    version_name: "1.0.3",
    minimum_chrome_version: "111",
    permissions: ["storage"],
    optional_host_permissions: ["https://*/*", "http://localhost/*", "http://127.0.0.1/*"],
    web_accessible_resources: [{ resources: ["page-bridge.js"], matches: ["https://*/*"] }],
    background: { service_worker: "background.js", type: "module" },
    content_scripts: [
      {
        matches: ["https://*/*"],
        js: ["page-bridge.js"],
        world: "MAIN",
        run_at: "document_start",
        all_frames: true,
      },
      {
        matches: ["https://*/*"],
        js: ["content-script.js"],
        world: "ISOLATED",
        run_at: "document_start",
        all_frames: true,
      },
    ],
  };
  const snapshot = structuredClone(chromeManifest);

  const firefox = createFirefoxManifest(chromeManifest);
  assert.deepEqual(chromeManifest, snapshot, "Input manifest must not be mutated");
  assert.equal(firefox.minimum_chrome_version, undefined);
  assert.equal(firefox.version, FIREFOX_EXTENSION_VERSION);
  assert.equal(firefox.version, "1.0.0");
  assert.equal(firefox.version_name, undefined);
  assert.equal(createFirefoxManifest(chromeManifest, { version: "1.2.3" }).version, "1.2.3");
  for (const badVersion of ["", "1.0.0-beta", 100]) {
    assert.throws(
      () => createFirefoxManifest(chromeManifest, { version: badVersion }),
      /Invalid Firefox extension version/,
    );
  }
  assert.equal(firefox.web_accessible_resources, undefined);
  assert.deepEqual(firefox.background, { scripts: ["background.js"], type: "module" });
  assert.equal(firefox.background.service_worker, undefined);
  assert.equal(DEFAULT_GECKO_ID, "shader-avatar@luke-morgan.com");
  assert.deepEqual(firefox.browser_specific_settings?.gecko, {
    id: DEFAULT_GECKO_ID,
    strict_min_version: MIN_FIREFOX_VERSION,
    data_collection_permissions: { required: ["none"] },
  });
  assert.deepEqual(firefox.permissions, ["storage"]);
  assert.deepEqual(firefox.optional_host_permissions, chromeManifest.optional_host_permissions);
  assert.equal(firefox.content_scripts.find((c) => c.world === "MAIN")?.js[0], "page-bridge.js");
  assert.equal(firefox.name, chromeManifest.name);
  assert.equal(firefox.name, "GravatarV2: Real-time Video Avatar");
  assert.equal(firefox.description, chromeManifest.description);
  assert.ok(firefox.name.length <= FIREFOX_MAX_NAME_LENGTH);
  assert.throws(
    () => createFirefoxManifest({ ...chromeManifest, name: "G".repeat(46) }),
    /Invalid Firefox extension name/,
  );
  assert.equal(createFirefoxManifest(chromeManifest, { name: "Custom Name" }).name, "Custom Name");
  assert.equal(
    createFirefoxManifest(chromeManifest, { name: "G".repeat(45) }).name,
    "G".repeat(45),
  );
  for (const badName of ["", "   ", "G".repeat(46), 123]) {
    assert.throws(
      () => createFirefoxManifest(chromeManifest, { name: badName }),
      /Invalid Firefox extension name/,
    );
  }
  assert.equal(firefox.short_name, chromeManifest.short_name);
  assert.equal(firefox.action?.default_title, chromeManifest.action.default_title);
  assert.equal(
    firefox.content_scripts.find((c) => c.world === "ISOLATED")?.js[0],
    "content-script.js",
  );
});

Deno.test("auditExtensionForFirefox passes on built output and rejects manifest/security violations", async () => {
  const releaseManifest = JSON.parse(
    await Deno.readTextFile(new URL("dist/firefox/release-manifest.json", ROOT)),
  );
  const relFiles = releaseManifest.entries.map((e) => e.path);
  const audited = await auditExtensionForFirefox(relFiles);
  assert.equal(audited.manifest_version, 3);
  assert.equal(audited.name, "GravatarV2: Real-time Video Avatar");
  assert.equal(audited.short_name, "GravatarV2");
  assert.equal(audited.action?.default_title, "GravatarV2");
  assert.ok(
    audited.description.length <= 132,
    `audited.description exceeds 132 chars (${audited.description.length})`,
  );
  assert.match(audited.description, /Google Meet/i);
  assert.match(audited.description, /Zoom/i);
  assert.match(audited.description, /Slack/i);
  assert.match(audited.description, /Microsoft Teams/i);
  assert.match(audited.description, /WebRTC/i);

  const validBase = {
    manifest_version: 3,
    name: "Shader Avatar",
    description: "Live WebGL2 call avatar.",
    content_security_policy: { extension_pages: "script-src 'self'; object-src 'none'" },
    background: { scripts: ["background.js"], type: "module" },
    browser_specific_settings: {
      gecko: {
        id: "shader-avatar@luke-morgan.com",
        strict_min_version: "140.0",
        data_collection_permissions: { required: ["none"] },
      },
    },
    content_scripts: [
      { matches: ["https://*/*"], js: ["content-script.js"], run_at: "document_start" },
    ],
  };

  async function expectAuditFailure(manifest, extraFiles = {}, pattern = /Firefox Audit:/) {
    const files = {
      "manifest.json": JSON.stringify(manifest),
      "background.js": "export const ok = true;",
      "content-script.js": "export const cs = true;",
      ...extraFiles,
    };
    await assert.rejects(
      () => auditExtensionForFirefox(Object.keys(files), undefined, async (rel) => files[rel]),
      pattern,
    );
  }

  const boundaryFiles = {
    "manifest.json": JSON.stringify({ ...validBase, name: "G".repeat(45) }),
    "background.js": "export const ok = true;",
    "content-script.js": "export const cs = true;",
  };
  await auditExtensionForFirefox(
    Object.keys(boundaryFiles),
    undefined,
    async (rel) => boundaryFiles[rel],
  );

  await expectAuditFailure({ ...validBase, manifest_version: 2 }, {}, /manifest_version/);
  await expectAuditFailure({ ...validBase, name: "" }, {}, /manifest\.name/);
  await expectAuditFailure({ ...validBase, name: "   " }, {}, /manifest\.name/);
  await expectAuditFailure({ ...validBase, name: "G".repeat(46) }, {}, /manifest\.name/);
  await expectAuditFailure({ ...validBase, description: "" }, {}, /manifest\.description/);
  await expectAuditFailure(
    { ...validBase, description: "D".repeat(133) },
    {},
    /manifest\.description/,
  );
  await expectAuditFailure(
    { ...validBase, background: { service_worker: "background.js", scripts: ["background.js"] } },
    {},
    /service_worker/,
  );
  await expectAuditFailure(
    { ...validBase, background: { type: "module" } },
    {},
    /background\.scripts/,
  );
  await expectAuditFailure(
    {
      ...validBase,
      browser_specific_settings: {
        gecko: { ...validBase.browser_specific_settings.gecko, id: "bad-id" },
      },
    },
    {},
    /gecko\.id/,
  );
  await expectAuditFailure(
    {
      ...validBase,
      browser_specific_settings: {
        gecko: { ...validBase.browser_specific_settings.gecko, strict_min_version: "128.0" },
      },
    },
    {},
    />= 140\.0/,
  );
  await expectAuditFailure(
    {
      ...validBase,
      browser_specific_settings: {
        gecko: { id: "shader-avatar@luke-morgan.com", strict_min_version: "140.0" },
      },
    },
    {},
    /data_collection_permissions/,
  );
  await expectAuditFailure(
    { ...validBase, action: { default_popup: "missing.html" } },
    {},
    /missing file/,
  );
  await expectAuditFailure(
    {
      ...validBase,
      content_scripts: [{ matches: ["http://example.com/*"], js: ["content-script.js"] }],
    },
    {},
    /insecure content_scripts/,
  );
  await expectAuditFailure(validBase, { "background.js": "eval('1');" }, /eval\(\)/);
  await expectAuditFailure(
    validBase,
    { "background.js": "new Function('return 1');" },
    /new Function\(\)/,
  );
  await expectAuditFailure(
    validBase,
    { "background.js": "document.write('x');" },
    /document\.write\(\)/,
  );
  await expectAuditFailure(
    validBase,
    { "background.js": "el.innerHTML = '';" },
    /innerHTML assignment/,
  );
  await expectAuditFailure(
    validBase,
    { "popup.html": "<html><script>alert(1)</script></html>" },
    /inline <script>/,
  );
  await expectAuditFailure(
    validBase,
    { "popup.html": '<html><script src="https://evil.example/x.js"></script></html>' },
    /remote script/,
  );
});

Deno.test("dist/firefox/ release-manifest, .xpi archive, and JS files pass integrity and innerHTML checks", async () => {
  const releaseManifest = JSON.parse(
    await Deno.readTextFile(new URL("dist/firefox/release-manifest.json", ROOT)),
  );
  assert.equal(releaseManifest.version, "1.0.0");
  assert.equal(releaseManifest.geckoId, "shader-avatar@luke-morgan.com");
  assert.equal(releaseManifest.xpiFile, "dist/firefox/shader-avatar-firefox-v1.0.0.xpi");
  const xpiBytes = await Deno.readFile(new URL(releaseManifest.xpiFile, ROOT));

  assert.deepEqual(Array.from(xpiBytes.slice(0, 4)), [0x50, 0x4b, 0x03, 0x04]);
  assert.equal(xpiBytes.length, releaseManifest.xpiSizeBytes);
  assert.equal(await sha256Hex(xpiBytes), releaseManifest.xpiSha256);

  const zipNames = readZipCentralDirectoryNames(xpiBytes);
  assert.equal(zipNames.length, releaseManifest.entryCount);
  for (
    const required of [
      "manifest.json",
      "background.js",
      "content-script.js",
      "page-bridge.js",
      "popup.html",
      "options.html",
    ]
  ) {
    assert.ok(zipNames.includes(required), `.xpi must contain ${required} at root`);
  }
  for (const name of zipNames) {
    assert.ok(!name.startsWith("extension/"), `Unexpected extension/ prefix in XPI: ${name}`);
    assert.ok(!name.includes(".DS_Store"), `Unexpected .DS_Store in XPI: ${name}`);
    assert.ok(!name.startsWith("tests/"), `Unexpected tests/ directory in XPI: ${name}`);
    assert.ok(
      !name.split("/").some((seg) => seg.startsWith(".")),
      `Hidden file found in XPI: ${name}`,
    );
  }

  for (const entry of releaseManifest.entries) {
    const data = await Deno.readFile(new URL(`dist/firefox/web-extension/${entry.path}`, ROOT));
    assert.equal(data.length, entry.sizeBytes, `Size mismatch for ${entry.path}`);
    assert.equal(await sha256Hex(data), entry.sha256, `SHA-256 mismatch for ${entry.path}`);
    if (entry.path.endsWith(".js")) {
      const text = new TextDecoder().decode(data);
      assert.equal(
        text.includes(".innerHTML"),
        false,
        `Packaged JS must not reference .innerHTML: ${entry.path}`,
      );
    }
  }
});

Deno.test("options.js wires #llm-provider-guide safely without innerHTML", async () => {
  const h = await loadOptionsHarness();
  try {
    const guideEl = h.elements.get("llm-provider-guide");
    assert.ok(guideEl.children.length > 0, "Expected options.js to populate #llm-provider-guide");
    assert.equal(guideEl.children[0].tagName, "OL");
  } finally {
    h.restore();
  }
});

Deno.test("options.js populates #llm-model-select, hydrates GET_LLM_SESSION_USAGE, and focuses #llm-model-select on hash", async () => {
  const h = await loadOptionsHarness({
    hash: "#llm-model-select",
    provider: "gemini",
    endpointUrl: "https://generativelanguage.googleapis.com/v1beta",
    model: "gemini-3.5-flash-lite",
    runtimeSendMessage: async (msg) => {
      if (msg.type === "GET_LLM_SESSION_USAGE") {
        return {
          ok: true,
          sessionUsage: {
            totalRequests: 3,
            byModel: [
              {
                provider: "gemini",
                model: "gemini-3.5-flash-lite",
                requests: 3,
                succeeded: 2,
                rateLimited: 1,
                lastStatus: "rate_limited",
                lastLimitReason: "Rate limit exceeded (429): quota",
                retryAfterSeconds: 20,
                lastRequestAt: 1,
              },
            ],
            lastRateLimited: {
              provider: "gemini",
              model: "gemini-3.5-flash-lite",
              reason: "Rate limit exceeded (429): quota",
              retryAfterSeconds: 20,
              at: 1,
            },
          },
        };
      }
      return { ok: true, message: "OK" };
    },
  });
  try {
    await flushMicrotasks();
    const selectEl = h.elements.get("llm-model-select");
    assert.ok(selectEl.children.length > 0, "Expected #llm-model-select options");
    assert.equal(selectEl.focused, true, "Expected #llm-model-select to be focused on hash");
    assert.ok(
      h.sentMessages.some((m) => m.type === "GET_LLM_SESSION_USAGE"),
      "Expected options.js to send GET_LLM_SESSION_USAGE on init",
    );
    assert.match(h.elements.get("llm-usage-status").textContent, /3 on gemini-3\.5-flash-lite/);
    assert.equal(h.elements.get("llm-rate-limit-banner").hidden, false);
  } finally {
    h.restore();
  }
});

Deno.test("background.js exposes GET_LLM_SESSION_USAGE and attaches sessionUsage and limitReached on 429", async () => {
  const bg = await loadBackgroundHarness({
    fetchImpl: async () =>
      new Response(JSON.stringify({ error: { message: "Quota hit" } }), {
        status: 429,
        headers: { "Retry-After": "12" },
      }),
  });
  try {
    const gen = await bg.send({
      type: "GENERATE_CUSTOM_SHADER",
      requestId: "r-429",
      prompt: "Neon fox",
    });
    assert.equal(gen.handled, true);
    assert.equal(gen.resp.ok, false);
    assert.equal(gen.resp.code, "RATE_LIMIT");
    assert.equal(gen.resp.limitReached, true);
    assert.equal(gen.resp.retryAfterSeconds, 12);
    assert.ok(gen.resp.sessionUsage && gen.resp.sessionUsage.totalRequests >= 1);

    const usageResp = await bg.send({ type: "GET_LLM_SESSION_USAGE" });
    assert.equal(usageResp.handled, true);
    assert.equal(usageResp.resp.ok, true);
    assert.ok(usageResp.resp.sessionUsage.totalRequests >= 1);
  } finally {
    bg.restore();
  }
});

Deno.test("background.js syncs custom call-site scripts on install, startup, permissions.onRemoved, and SYNC_CUSTOM_CALL_SITES", async () => {
  // Happy path
  {
    const bg = await loadBackgroundHarness({
      customSites: ["https://calls.example.com/*"],
      grantedOrigins: ["https://calls.example.com/*"],
    });
    try {
      for (const fn of bg.installedListeners) fn();
      await flushMicrotasks();
      assert.ok(bg.scriptingCalls.some(([name]) => name === "registerContentScripts"));

      bg.scriptingCalls.length = 0;
      for (const fn of bg.startupListeners) fn();
      await flushMicrotasks();
      assert.ok(bg.scriptingCalls.some(([name]) => name === "registerContentScripts"));

      bg.scriptingCalls.length = 0;
      assert.equal(bg.permissionRemovedListeners.length, 1);
      for (const fn of bg.permissionRemovedListeners) {
        fn({ origins: ["https://calls.example.com/*"] });
      }
      await flushMicrotasks();
      assert.ok(bg.scriptingCalls.some(([name]) => name === "getRegisteredContentScripts"));

      bg.scriptingCalls.length = 0;
      const syncMsg = await bg.send({ type: "SYNC_CUSTOM_CALL_SITES" });
      assert.equal(syncMsg.handled, true);
      assert.equal(syncMsg.resp.ok, true);
      assert.deepEqual(syncMsg.resp.origins, ["https://calls.example.com/*"]);
      assert.equal(syncMsg.resp.mainRegistered, true);
      assert.equal(syncMsg.resp.isolatedRegistered, true);
    } finally {
      bg.restore();
    }
  }

  // Sad path: missing permissions/scripting APIs do not throw on startup
  {
    const bg = await loadBackgroundHarness({ omitPermissions: true, omitScripting: true });
    try {
      assert.equal(bg.permissionRemovedListeners.length, 0);
      const syncMsg = await bg.send({ type: "SYNC_CUSTOM_CALL_SITES" });
      assert.equal(syncMsg.handled, true);
      assert.equal(syncMsg.resp.ok, true);
      assert.equal(syncMsg.resp.mainRegistered, false);
      assert.equal(syncMsg.resp.isolatedRegistered, false);
    } finally {
      bg.restore();
    }
  }

  // Sad path: unexpected throw during SYNC_CUSTOM_CALL_SITES returns INTERNAL error
  {
    const bg = await loadBackgroundHarness({
      customSites: ["https://calls.example.com/*"],
      grantedOrigins: ["https://calls.example.com/*"],
      registerError: new Error("scripting unavailable"),
    });
    try {
      const syncMsg = await bg.send({ type: "SYNC_CUSTOM_CALL_SITES" });
      assert.equal(syncMsg.handled, true);
      assert.equal(syncMsg.resp.ok, false);
      assert.match(syncMsg.resp.error ?? "", /scripting unavailable/i);
    } finally {
      bg.restore();
    }
  }
});

Deno.test("options.js error banner starts hidden, displays real errors, clears on recovery, and suppresses whitespace-only messages", async () => {
  {
    const h = await loadOptionsHarness({ endpointUrl: "http://example.com/v1" });
    try {
      assert.equal(h.elements.get("options-error").hidden, true);
      assert.equal(h.elements.get("options-error").textContent, "");

      const saveClick = h.elements.get("llm-save-btn").dispatchEvent("click");
      await Promise.all(saveClick);
      await flushMicrotasks();
      assert.equal(h.elements.get("options-error").hidden, false);
      assert.match(h.elements.get("options-error").textContent, /https:\/\//i);

      const clearClick = h.elements.get("llm-clear-key-btn").dispatchEvent("click");
      await Promise.all(clearClick);
      await flushMicrotasks();
      assert.equal(h.elements.get("options-error").hidden, true);
      assert.equal(h.elements.get("options-error").textContent, "");
    } finally {
      h.restore();
    }
  }

  {
    const h = await loadOptionsHarness({
      permissionResult: true,
      runtimeSendMessage: async () => ({ ok: false, error: "   " }),
    });
    try {
      const testClick = h.elements.get("llm-test-btn").dispatchEvent("click");
      await Promise.all(testClick);
      await flushMicrotasks();
      assert.equal(h.elements.get("options-error").hidden, true);
      assert.equal(h.elements.get("options-error").textContent, "");
    } finally {
      h.restore();
    }
  }
});

Deno.test("options.js manages Custom Call Sites safely (add, normalize, built-in skip, deny, double-tap guard, remove)", async () => {
  // Happy path: add, normalize, double-tap guard, and remove
  {
    let resolveReq = null;
    let firstDeferred = true;
    const h = await loadOptionsHarness({
      permissionHandler() {
        if (firstDeferred) {
          firstDeferred = false;
          return new Promise((resolve) => {
            resolveReq = resolve;
          });
        }
        return Promise.resolve(true);
      },
    });
    try {
      const input = h.elements.get("custom-site-input");
      const addBtn = h.elements.get("add-custom-site-btn");
      const list = h.elements.get("custom-sites-list");
      const status = h.elements.get("custom-sites-status");

      // Invalid/restricted URL skips permissions.request
      h.events.length = 0;
      input.value = "chrome://extensions";
      await Promise.all(addBtn.dispatchEvent("click"));
      await flushMicrotasks();
      assert.equal(h.events.some(([k]) => k === "permissions.request"), false);
      assert.equal(h.elements.get("options-error").hidden, false);

      // Built-in site notifies user without duplicating or calling permissions.request
      h.events.length = 0;
      input.value = "https://meet.google.com/abc";
      await Promise.all(addBtn.dispatchEvent("click"));
      await flushMicrotasks();
      assert.equal(h.events.some(([k]) => k === "permissions.request"), false);
      assert.match(status.textContent, /already supported/i);
      assert.equal(list.children.length, 0);

      // Add unlisted URL with path/query -> synchronous request + double-tap guard
      h.events.length = 0;
      input.value = "https://calls.example.com/meeting/42?foo=bar";
      const click1 = addBtn.dispatchEvent("click");
      assert.deepEqual(h.events[0], ["permissions.request", ["https://calls.example.com/*"]]);
      assert.equal(addBtn.disabled, true);
      addBtn.dispatchEvent("click");
      assert.equal(
        h.events.filter(([k]) => k === "permissions.request").length,
        1,
        "Double-click must not issue duplicate permissions.request calls",
      );
      resolveReq(true);
      await Promise.all(click1);
      await flushMicrotasks();
      assert.equal(addBtn.disabled, false);
      assert.equal(input.value, "");
      assert.deepEqual(h.localMem.get("shaderAvatarCustomSites"), ["https://calls.example.com/*"]);
      assert.equal(list.children.length, 1);

      const row = list.children[0];
      const removeBtn = row.children.find((child) => child.tagName === "BUTTON");
      assert.ok(removeBtn, "Custom site row must include a Remove button");
      await Promise.all(removeBtn.dispatchEvent("click"));
      await flushMicrotasks();
      assert.deepEqual(h.localMem.get("shaderAvatarCustomSites"), []);
      assert.equal(list.children.length, 0);
    } finally {
      h.restore();
    }
  }

  // Denied permission leaves list unchanged and shows error
  {
    const h = await loadOptionsHarness({ permissionResult: false });
    try {
      const input = h.elements.get("custom-site-input");
      const addBtn = h.elements.get("add-custom-site-btn");
      const list = h.elements.get("custom-sites-list");

      input.value = "https://denied.example.com/call";
      await Promise.all(addBtn.dispatchEvent("click"));
      await flushMicrotasks();
      assert.equal(h.elements.get("options-error").hidden, false);
      assert.match(h.elements.get("options-error").textContent, /denied/i);
      assert.equal(list.children.length, 0);
    } finally {
      h.restore();
    }
  }
});

Deno.test("background.js persists sleeping between paced requests and settles cleanly on ready or cancel", async () => {
  const validGlsl =
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(0.1,0.7,0.9,1.0);}";
  const brief = "Geometric cyan fox emblem with smooth breathing rim glow.";
  const origDateNow = Date.now;
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  const collapseAdjacent = (statuses) =>
    statuses.filter((status, idx) => idx === 0 || status !== statuses[idx - 1]);

  // Happy path: refine -> sleep -> generate (INVALID_GLSL) -> sleep -> repair -> ready, then REPAIR_CUSTOM_SHADER
  {
    let fakeNow = 10000;
    let calls = 0;
    resetLlmRequestPacer();
    Date.now = () => fakeNow;
    globalThis.setTimeout = /** @type {any} */ ((fn, ms) => {
      if (ms === 1500) {
        fakeNow += ms;
        queueMicrotask(fn);
        return 1;
      }
      return origSetTimeout(fn, ms);
    });
    globalThis.clearTimeout = /** @type {any} */ ((id) => {
      if (id === 1) return;
      return origClearTimeout(id);
    });

    const bg = await loadBackgroundHarness({
      fetchImpl: async () => {
        calls++;
        const text = calls === 1 ? brief : calls === 2 ? "void main() {}" : validGlsl;
        return new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    });
    try {
      const gen = await bg.send({
        type: "GENERATE_CUSTOM_SHADER",
        requestId: "req-sleep-bg",
        prompt: "Neon fox",
      });
      assert.equal(gen.handled, true);
      assert.equal(gen.resp.ok, true);
      assert.equal(calls, 3);
      assert.deepEqual(
        collapseAdjacent(bg.genStateHistory.map((s) => s.status)),
        ["refining", "sleeping", "generating", "repairing", "sleeping", "repairing", "ready"],
      );
      assert.equal(bg.sessionMem.get("shaderAvatarCustomGenState")?.status, "ready");

      bg.genStateHistory.length = 0;
      const rep = await bg.send({
        type: "REPAIR_CUSTOM_SHADER",
        requestId: "req-sleep-bg-r1",
        prompt: "Neon fox",
        brokenGlsl: "void main() {}",
        compilerError: "syntax error",
        attempt: 1,
        refinedPrompt: brief,
      });
      assert.equal(rep.handled, true);
      assert.equal(rep.resp.ok, true);
      assert.equal(calls, 4);
      assert.deepEqual(
        collapseAdjacent(bg.genStateHistory.map((s) => s.status)),
        ["repairing", "sleeping", "repairing", "ready"],
      );
      assert.equal(bg.sessionMem.get("shaderAvatarCustomGenState")?.status, "ready");
    } finally {
      bg.restore();
      resetLlmRequestPacer();
      Date.now = origDateNow;
      globalThis.setTimeout = origSetTimeout;
      globalThis.clearTimeout = origClearTimeout;
    }
  }

  // Sad path: cancel during sleeping settles to idle without sending Stage 2
  {
    const fakeNow = 20000;
    let calls = 0;
    let timerSeq = 1000;
    /** @type {Map<number, () => void>} */
    const heldTimers = new Map();
    resetLlmRequestPacer();
    Date.now = () => fakeNow;
    globalThis.setTimeout = /** @type {any} */ ((fn, ms) => {
      if (ms === 1500) {
        const id = ++timerSeq;
        heldTimers.set(id, fn);
        return id;
      }
      return origSetTimeout(fn, ms);
    });
    globalThis.clearTimeout = /** @type {any} */ ((id) => {
      if (heldTimers.has(id)) {
        heldTimers.delete(id);
        return;
      }
      return origClearTimeout(id);
    });

    const bg = await loadBackgroundHarness({
      fetchImpl: async () => {
        calls++;
        return new Response(JSON.stringify({ choices: [{ message: { content: brief } }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    });
    try {
      const genPromise = bg.send({
        type: "GENERATE_CUSTOM_SHADER",
        requestId: "req-sleep-cancel",
        prompt: "Neon fox",
      });
      for (let i = 0; i < 20; i++) {
        if (bg.genStateHistory.some((s) => s.status === "sleeping")) break;
        await new Promise((r) => origSetTimeout(r, 0));
      }
      assert.ok(bg.genStateHistory.some((s) => s.status === "sleeping"));

      const cancelRes = await bg.send({ type: "CANCEL_CUSTOM_SHADER" });
      assert.equal(cancelRes.handled, true);
      assert.equal(cancelRes.resp.ok, true);

      const genRes = await genPromise;
      assert.equal(genRes.handled, true);
      assert.equal(genRes.resp.ok, false);
      assert.equal(genRes.resp.code, "ABORTED");
      assert.equal(calls, 1);
      assert.equal(bg.sessionMem.get("shaderAvatarCustomGenState")?.status, "idle");
      assert.equal(bg.genStateHistory.some((s) => s.status === "generating"), false);
      assert.equal(bg.genStateHistory.some((s) => s.status === "repairing"), false);
    } finally {
      bg.restore();
      resetLlmRequestPacer();
      Date.now = origDateNow;
      globalThis.setTimeout = origSetTimeout;
      globalThis.clearTimeout = origClearTimeout;
    }
  }
});

Deno.test("background.js routes promptMode across Stage 1, Stage 2, and Stage 3 repairs", async () => {
  const validGlsl =
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(0.1,0.7,0.9,1.0);}";
  const brief = "Bold cybernetic fox mask or synthwave canyon horizon.";
  const origDateNow = Date.now;
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  let fakeNow = 30000;
  Date.now = () => fakeNow;
  globalThis.setTimeout = /** @type {any} */ ((fn, ms) => {
    if (ms === 1500) {
      fakeNow += ms;
      queueMicrotask(fn);
      return 1;
    }
    return origSetTimeout(fn, ms);
  });
  globalThis.clearTimeout = /** @type {any} */ ((id) => {
    if (id === 1) return;
    return origClearTimeout(id);
  });

  try {
    // 1. Explicit character & scene promptMode on GENERATE_CUSTOM_SHADER
    for (
      const [promptMode, expectedStage1, expectedStage2] of [
        ["character", CHARACTER_REFINEMENT_SYSTEM_PROMPT, CHARACTER_SHADER_SYSTEM_PROMPT],
        ["scene", SCENE_REFINEMENT_SYSTEM_PROMPT, SCENE_SHADER_SYSTEM_PROMPT],
      ]
    ) {
      resetLlmRequestPacer();
      const bodies = [];
      const bg = await loadBackgroundHarness({
        fetchImpl: async (_url, init) => {
          const body = JSON.parse(String(init?.body ?? "{}"));
          bodies.push(body);
          const text = bodies.length === 1 ? brief : validGlsl;
          return new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        },
      });
      try {
        const res = await bg.send({
          type: "GENERATE_CUSTOM_SHADER",
          requestId: `req-mode-${promptMode}`,
          prompt: "Neon fox",
          promptMode,
        });
        assert.equal(res.resp.ok, true);
        assert.equal(bodies.length, 2);
        assert.equal(bodies[0].messages[0].content, expectedStage1);
        assert.equal(bodies[1].messages[0].content, expectedStage2);
      } finally {
        bg.restore();
      }
    }

    // 2. Omitted promptMode falls back to stored AvatarSettings.custom.promptMode
    {
      resetLlmRequestPacer();
      const bodies = [];
      const bg = await loadBackgroundHarness({
        storedSettings: {
          version: 1,
          enabled: true,
          shader: "custom",
          custom: {
            prompt: "Synthwave canyon",
            title: "Synthwave canyon",
            updatedAt: 1,
            audioReactive: true,
            cameraEnabled: true,
            promptMode: "scene",
          },
        },
        fetchImpl: async (_url, init) => {
          const body = JSON.parse(String(init?.body ?? "{}"));
          bodies.push(body);
          const text = bodies.length === 1 ? brief : validGlsl;
          return new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        },
      });
      try {
        const res = await bg.send({
          type: "GENERATE_CUSTOM_SHADER",
          requestId: "req-mode-fallback",
          prompt: "Synthwave canyon",
        });
        assert.equal(res.resp.ok, true);
        assert.equal(bodies.length, 2);
        assert.equal(bodies[0].messages[0].content, SCENE_REFINEMENT_SYSTEM_PROMPT);
        assert.equal(bodies[1].messages[0].content, SCENE_SHADER_SYSTEM_PROMPT);
      } finally {
        bg.restore();
      }
    }

    // 3. Auto INVALID_GLSL repair retry and REPAIR_CUSTOM_SHADER respect promptMode
    for (
      const [promptMode, expectedStage1, expectedSystem] of [
        ["character", CHARACTER_REFINEMENT_SYSTEM_PROMPT, CHARACTER_SHADER_SYSTEM_PROMPT],
        ["scene", SCENE_REFINEMENT_SYSTEM_PROMPT, SCENE_SHADER_SYSTEM_PROMPT],
      ]
    ) {
      resetLlmRequestPacer();
      const bodies = [];
      let callCount = 0;
      const bg = await loadBackgroundHarness({
        fetchImpl: async (_url, init) => {
          const body = JSON.parse(String(init?.body ?? "{}"));
          bodies.push(body);
          callCount += 1;
          const text = callCount === 1 ? brief : callCount === 2 ? "void main(){}" : validGlsl;
          return new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        },
      });
      try {
        const res = await bg.send({
          type: "GENERATE_CUSTOM_SHADER",
          requestId: `req-mode-repair-${promptMode}`,
          prompt: "Neon fox",
          promptMode,
        });
        assert.equal(res.resp.ok, true);
        assert.equal(bodies.length, 3);
        assert.equal(bodies[0].messages[0].content, expectedStage1);
        assert.equal(bodies[1].messages[0].content, expectedSystem);
        assert.equal(bodies[2].messages[0].content, expectedSystem);

        bodies.length = 0;
        const rep = await bg.send({
          type: "REPAIR_CUSTOM_SHADER",
          requestId: `req-mode-manual-repair-${promptMode}`,
          prompt: "Neon fox",
          promptMode,
          brokenGlsl: "void main(){}",
          compilerError: "syntax error",
          attempt: 1,
        });
        assert.equal(rep.resp.ok, true);
        assert.equal(bodies.length, 1);
        assert.equal(bodies[0].messages[0].content, expectedSystem);
      } finally {
        bg.restore();
      }
    }

    // 4. Omitted promptMode on REPAIR_CUSTOM_SHADER falls back to stored AvatarSettings.custom.promptMode
    {
      resetLlmRequestPacer();
      const bodies = [];
      const bg = await loadBackgroundHarness({
        storedSettings: {
          version: 1,
          enabled: true,
          shader: "custom",
          custom: {
            prompt: "Synthwave canyon",
            title: "Synthwave canyon",
            updatedAt: 1,
            audioReactive: true,
            cameraEnabled: true,
            promptMode: "scene",
          },
        },
        fetchImpl: async (_url, init) => {
          bodies.push(JSON.parse(String(init?.body ?? "{}")));
          return new Response(JSON.stringify({ choices: [{ message: { content: validGlsl } }] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        },
      });
      try {
        const rep = await bg.send({
          type: "REPAIR_CUSTOM_SHADER",
          requestId: "req-mode-repair-fallback",
          prompt: "Synthwave canyon",
          brokenGlsl: "void main(){}",
          compilerError: "syntax error",
          attempt: 1,
        });
        assert.equal(rep.resp.ok, true);
        assert.equal(bodies.length, 1);
        assert.equal(bodies[0].messages[0].content, SCENE_SHADER_SYSTEM_PROMPT);
      } finally {
        bg.restore();
      }
    }
  } finally {
    resetLlmRequestPacer();
    Date.now = origDateNow;
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
  }
});
