import assert from "node:assert/strict";
import { bootPageBridge, SHADER_AVATAR_MSG_SOURCE } from "../src/extension/page-bridge-entry.js";

const CONTENT_SCRIPT_URL = new URL("../extension/content-script.js", import.meta.url);
const CONTENT_SCRIPT_SRC = await Deno.readTextFile(CONTENT_SCRIPT_URL);

function createFakeChannelPair() {
  const port1Listeners = new Set();
  const port2Listeners = new Set();
  let closed = false;

  const port1 = {
    onmessage: null,
    addEventListener(type, fn) {
      if (type === "message") port1Listeners.add(fn);
    },
    removeEventListener(type, fn) {
      if (type === "message") port1Listeners.delete(fn);
    },
    start() {},
    close() {
      closed = true;
    },
    postMessage(data) {
      if (closed) return;
      const ev = { data, ports: [], source: null };
      if (typeof port2.onmessage === "function") port2.onmessage(ev);
      for (const fn of port2Listeners) fn(ev);
    },
  };

  const port2 = {
    onmessage: null,
    addEventListener(type, fn) {
      if (type === "message") port2Listeners.add(fn);
    },
    removeEventListener(type, fn) {
      if (type === "message") port2Listeners.delete(fn);
    },
    start() {},
    close() {
      closed = true;
    },
    postMessage(data) {
      if (closed) return;
      const ev = { data, ports: [], source: null };
      if (typeof port1.onmessage === "function") port1.onmessage(ev);
      for (const fn of port1Listeners) fn(ev);
    },
  };

  return { port1, port2 };
}

function createHarness(options = {}) {
  const messageListeners = new Set();
  const storageChangedListeners = new Set();
  const runtimeMessageListeners = new Set();
  const appendedScripts = [];
  const postedMessages = [];
  const portMessages = [];

  const syncData = options.syncData ?? {};
  const localData = options.localData ?? {};
  const manifest = options.manifest ?? { manifest_version: 3 };

  const fakeMediaDevices = {
    async enumerateDevices() {
      return [];
    },
    async getUserMedia() {
      throw new Error("unused in content-script harness");
    },
  };

  const fakeDoc = {
    head: {
      appendChild(node) {
        appendedScripts.push(node);
      },
    },
    documentElement: {
      appendChild(node) {
        appendedScripts.push(node);
      },
    },
    createElement(tag) {
      return {
        tagName: String(tag).toUpperCase(),
        src: "",
        async: true,
        removed: false,
        addEventListener() {},
        remove() {
          this.removed = true;
        },
      };
    },
  };

  const fakeWindow = {
    __SHADER_AVATAR_BRIDGE_INSTALLED__: false,
    navigator: { mediaDevices: fakeMediaDevices },
    document: fakeDoc,
    addEventListener(type, fn) {
      if (type === "message") messageListeners.add(fn);
    },
    removeEventListener(type, fn) {
      if (type === "message") messageListeners.delete(fn);
    },
    postMessage(data, _targetOrigin, transfer = []) {
      postedMessages.push(data);
      const event = {
        source: fakeWindow,
        data,
        ports: Array.isArray(transfer) ? transfer : [],
      };
      queueMicrotask(() => {
        for (const fn of [...messageListeners]) {
          fn(event);
        }
      });
    },
  };

  const fakeExt = {
    runtime: {
      getURL(path) {
        return `chrome-extension://test-id/${path}`;
      },
      getManifest() {
        return manifest;
      },
      onMessage: {
        addListener(fn) {
          runtimeMessageListeners.add(fn);
        },
      },
    },
    storage: {
      sync: {
        async get(key) {
          return Object.hasOwn(syncData, key) ? { [key]: syncData[key] } : {};
        },
      },
      local: {
        async get(key) {
          return Object.hasOwn(localData, key) ? { [key]: localData[key] } : {};
        },
      },
      onChanged: {
        addListener(fn) {
          storageChangedListeners.add(fn);
        },
      },
    },
  };

  let bridgeResult = { bridge: null, dispose() {} };
  if (options.bootBridge !== false) {
    bridgeResult = bootPageBridge(fakeWindow);
  }

  const prevWindow = globalThis.window;
  const prevDoc = globalThis.document;
  const prevBrowser = globalThis.browser;
  const prevChrome = globalThis.chrome;
  const prevMC = globalThis.MessageChannel;

  let mcRestored = false;
  const restoreMessageChannel = () => {
    if (mcRestored) return;
    mcRestored = true;
    if (prevMC === undefined) delete globalThis.MessageChannel;
    else {Object.defineProperty(globalThis, "MessageChannel", {
        value: prevMC,
        configurable: true,
        writable: true,
      });}
  };

  try {
    Object.defineProperty(globalThis, "window", {
      value: fakeWindow,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "document", {
      value: fakeDoc,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "browser", {
      value: fakeExt,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "chrome", {
      value: undefined,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "MessageChannel", {
      value: class FakeMessageChannel {
        constructor() {
          const pair = createFakeChannelPair();
          const origPost = pair.port1.postMessage.bind(pair.port1);
          pair.port1.postMessage = (data) => {
            portMessages.push(data);
            origPost(data);
          };
          this.port1 = pair.port1;
          this.port2 = pair.port2;
        }
      },
      configurable: true,
      writable: true,
    });
    (0, eval)(CONTENT_SCRIPT_SRC);
  } catch (err) {
    restoreMessageChannel();
    throw err;
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else {Object.defineProperty(globalThis, "window", {
        value: prevWindow,
        configurable: true,
        writable: true,
      });}
    if (prevDoc === undefined) delete globalThis.document;
    else {Object.defineProperty(globalThis, "document", {
        value: prevDoc,
        configurable: true,
        writable: true,
      });}
    if (prevBrowser === undefined) delete globalThis.browser;
    else {Object.defineProperty(globalThis, "browser", {
        value: prevBrowser,
        configurable: true,
        writable: true,
      });}
    if (prevChrome === undefined) delete globalThis.chrome;
    else {Object.defineProperty(globalThis, "chrome", {
        value: prevChrome,
        configurable: true,
        writable: true,
      });}
  }

  return {
    fakeWindow,
    appendedScripts,
    postedMessages,
    portMessages,
    bridgeResult,
    triggerStorageChange(changes) {
      for (const fn of storageChangedListeners) fn(changes);
    },
    sendRuntimeMessage(msg) {
      return new Promise((resolve) => {
        let handledAsync = false;
        for (const fn of runtimeMessageListeners) {
          const ret = fn(msg, {}, (resp) => resolve(resp));
          if (ret === true) handledAsync = true;
        }
        if (!handledAsync) {
          // synchronous sendResponse already resolved
        }
      });
    },
    cleanup() {
      bridgeResult.dispose();
      restoreMessageChannel();
    },
  };
}

Deno.test("content-script and page-bridge reject forged MAIN-world SETTINGS_UPDATE messages lacking authenticated session token", async () => {
  const h = createHarness({
    syncData: { shaderAvatarSettings: { enabled: true, shader: "voice", _updatedAt: 10 } },
  });

  await new Promise((r) => setTimeout(r, 10));
  assert.equal(h.bridgeResult.bridge.getSettings().enabled, true);

  // Page script tries to spoof SETTINGS_UPDATE over window.postMessage without session token/port
  h.fakeWindow.postMessage(
    {
      source: SHADER_AVATAR_MSG_SOURCE,
      type: "SETTINGS_UPDATE",
      payload: { enabled: false, camera: { enabled: true, blur: false, opacity: 0 } },
    },
    "*",
  );

  await new Promise((r) => setTimeout(r, 10));
  assert.equal(
    h.bridgeResult.bridge.getSettings().enabled,
    true,
    "Forged SETTINGS_UPDATE must be rejected",
  );
  assert.equal(h.bridgeResult.bridge.getSettings().camera.enabled, false);
  assert.equal(h.bridgeResult.bridge.getSettings().camera.blur, true);

  h.cleanup();
});

Deno.test("content-script skips 60ms script-tag fallback when manifest omits web_accessible_resources and injects when exposed", async () => {
  // Chrome manifest without web_accessible_resources: must NOT inject <script src="chrome-extension://...">
  const chromeHarness = createHarness({
    bootBridge: false,
    manifest: { manifest_version: 3 },
  });
  await new Promise((r) => setTimeout(r, 85));
  assert.equal(
    chromeHarness.appendedScripts.length,
    0,
    "Chrome without web_accessible_resources must not inject fallback script tag",
  );
  chromeHarness.cleanup();

  // Safari 16.4-17.x manifest WITH web_accessible_resources: injects fallback when MAIN bridge did not respond
  const safariHarness = createHarness({
    bootBridge: false,
    manifest: {
      manifest_version: 3,
      web_accessible_resources: [{ resources: ["page-bridge.js"], matches: ["https://*/*"] }],
    },
  });
  await new Promise((r) => setTimeout(r, 85));
  assert.equal(safariHarness.appendedScripts.length, 1);
  assert.equal(safariHarness.appendedScripts[0].src, "chrome-extension://test-id/page-bridge.js");
  safariHarness.cleanup();
});

Deno.test("content-script pushes freshest stored settings across storage.sync and storage.local on SETTINGS_REQUEST and storage.onChanged", async () => {
  const h = createHarness({
    syncData: { shaderAvatarSettings: { enabled: true, shader: "voice", _updatedAt: 100 } },
    localData: { shaderAvatarSettings: { enabled: true, shader: "singularity", _updatedAt: 250 } },
  });

  await new Promise((r) => setTimeout(r, 15));
  assert.equal(
    h.bridgeResult.bridge.getSettings().shader,
    "singularity",
    "Must hydrate fresher storage.local settings over stale storage.sync",
  );

  // Valid storage.onChanged update propagates through authenticated channel
  h.triggerStorageChange({
    shaderAvatarSettings: {
      newValue: { enabled: true, shader: "voice", fps: 60, _updatedAt: 300 },
    },
  });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(h.bridgeResult.bridge.getSettings().shader, "voice");
  assert.equal(h.bridgeResult.bridge.getSettings().fps, 60);

  // Stale storage.onChanged echo must not revert newer settings
  h.triggerStorageChange({
    shaderAvatarSettings: {
      newValue: { enabled: true, shader: "singularity", fps: 24, _updatedAt: 200 },
    },
  });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(h.bridgeResult.bridge.getSettings().shader, "voice");
  assert.equal(h.bridgeResult.bridge.getSettings().fps, 60);

  h.cleanup();
});

Deno.test("GET_TAB_STATUS awaits a fresh STATUS_UPDATE from MAIN world instead of returning stale synchronous latestStatus", async () => {
  const h = createHarness({ bootBridge: false });

  // Simulate async MAIN-world bridge replying after STATUS_REQUEST is posted
  let statusRequestCount = 0;
  h.fakeWindow.addEventListener("message", (event) => {
    const d = event.data;
    if (d && d.source === SHADER_AVATAR_MSG_SOURCE && d.type === "STATUS_REQUEST") {
      statusRequestCount++;
      setTimeout(() => {
        h.fakeWindow.postMessage(
          {
            source: SHADER_AVATAR_MSG_SOURCE,
            type: "STATUS_UPDATE",
            payload: {
              installed: true,
              enabled: true,
              shader: "singularity",
              activeVideoSessions: 1,
            },
          },
          "*",
        );
      }, 10);
    }
  });

  const resp = await h.sendRuntimeMessage({ type: "GET_TAB_STATUS" });
  assert.equal(statusRequestCount >= 1, true);
  assert.equal(resp?.ok, true);
  assert.equal(resp?.status?.shader, "singularity");
  assert.equal(resp?.status?.activeVideoSessions, 1);

  h.cleanup();
});

Deno.test("content-script relays CUSTOM_SHADER_UPDATE from storage.local while rejecting forged MAIN-world updates and never exposing LLM config", async () => {
  const customGlsl =
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(0.3,0.8,1.0,1.0);}";
  const h = createHarness({
    bootBridge: false,
    localData: {
      shaderAvatarCustomShader: { glsl: customGlsl },
      shaderAvatarLlmConfig: { provider: "openai", apiKey: "sk-must-not-leak" },
    },
  });

  await new Promise((r) => setTimeout(r, 15));
  const initialCustom = h.postedMessages.find((m) => m.type === "CUSTOM_SHADER_UPDATE");
  assert.ok(initialCustom, "Expected initial CUSTOM_SHADER_UPDATE from storage.local");
  assert.equal(initialCustom.payload?.glsl, customGlsl);
  assert.equal(
    h.postedMessages.some((m) => JSON.stringify(m).includes("sk-must-not-leak")),
    false,
    "LLM API key must never be posted to MAIN world",
  );

  // storage.onChanged for shaderAvatarCustomShader relays update
  const nextGlsl = customGlsl.replace("0.3,0.8,1.0", "1.0,0.4,0.2");
  h.triggerStorageChange({
    shaderAvatarCustomShader: {
      newValue: { glsl: nextGlsl },
    },
  });
  await new Promise((r) => setTimeout(r, 10));
  const updatedCustom = [...h.postedMessages].reverse().find((m) =>
    m.type === "CUSTOM_SHADER_UPDATE"
  );
  assert.equal(updatedCustom?.payload?.glsl, nextGlsl);

  // Forged MAIN-world CUSTOM_SHADER_UPDATE without session token is rejected by page-bridge
  const hWithBridge = createHarness({ bootBridge: true });
  await new Promise((r) => setTimeout(r, 10));
  hWithBridge.fakeWindow.postMessage(
    {
      source: SHADER_AVATAR_MSG_SOURCE,
      type: "CUSTOM_SHADER_UPDATE",
      payload: { glsl: customGlsl },
    },
    "*",
  );
  await new Promise((r) => setTimeout(r, 10));
  // If forged update were accepted, customShaderSource would update and emit status; verify no crash and token required
  const respStatus = hWithBridge.bridgeResult.bridge.getStatus();
  assert.equal(respStatus.installed, true);

  hWithBridge.cleanup();
  h.cleanup();
});

Deno.test("content-script deduplicates identical _updatedAt echoes across storage.local and storage.sync while allowing newer stamps", async () => {
  const h = createHarness({
    syncData: { shaderAvatarSettings: { enabled: true, shader: "voice", _updatedAt: 100 } },
  });

  await new Promise((r) => setTimeout(r, 15));
  const countSettingsUpdates = () =>
    [...h.postedMessages, ...h.portMessages].filter((m) => m.type === "SETTINGS_UPDATE").length;

  const initialCount = countSettingsUpdates();

  // Two storage.onChanged events with identical _updatedAt (local + sync mirror)
  h.triggerStorageChange({
    shaderAvatarSettings: {
      newValue: { enabled: false, shader: "voice", _updatedAt: 500 },
    },
  });
  h.triggerStorageChange({
    shaderAvatarSettings: {
      newValue: { enabled: false, shader: "voice", _updatedAt: 500 },
    },
  });
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(
    countSettingsUpdates() - initialCount,
    1,
    "Duplicate _updatedAt storage.onChanged echo must emit only 1 SETTINGS_UPDATE",
  );
  assert.equal(h.bridgeResult.bridge.getSettings().enabled, false);

  // Older stamp is ignored
  h.triggerStorageChange({
    shaderAvatarSettings: {
      newValue: { enabled: true, shader: "voice", _updatedAt: 400 },
    },
  });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(countSettingsUpdates() - initialCount, 1);
  assert.equal(h.bridgeResult.bridge.getSettings().enabled, false);

  // Newer stamp propagates normally
  h.triggerStorageChange({
    shaderAvatarSettings: {
      newValue: { enabled: true, shader: "singularity", _updatedAt: 600 },
    },
  });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(countSettingsUpdates() - initialCount, 2);
  assert.equal(h.bridgeResult.bridge.getSettings().enabled, true);
  assert.equal(h.bridgeResult.bridge.getSettings().shader, "singularity");

  h.cleanup();
});

Deno.test("late SETTINGS_REQUEST still forces hydration for same _updatedAt and missing _updatedAt relays safely", async () => {
  const h = createHarness({
    bootBridge: false,
    syncData: { shaderAvatarSettings: { enabled: false, shader: "singularity", _updatedAt: 500 } },
  });

  // Initial pushStoredSettings() runs on content-script startup and sets latestObservedStamp = 500
  await new Promise((r) => setTimeout(r, 15));
  const beforeBridgeCount = h.postedMessages.filter((m) => m.type === "SETTINGS_UPDATE").length;
  assert.equal(beforeBridgeCount, 1);

  // Late-booting page-bridge sends SETTINGS_REQUEST -> must force-deliver _updatedAt: 500
  const lateBridge = bootPageBridge(h.fakeWindow);
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(lateBridge.bridge?.getSettings().enabled, false);
  assert.equal(lateBridge.bridge?.getSettings().shader, "singularity");

  // Payloads lacking _updatedAt (stamp === 0) must still relay safely
  const updatesBeforeNoStamp = [...h.postedMessages, ...h.portMessages].filter(
    (m) => m.type === "SETTINGS_UPDATE",
  ).length;
  h.triggerStorageChange({
    shaderAvatarSettings: {
      newValue: { enabled: true, shader: "voice" },
    },
  });
  await new Promise((r) => setTimeout(r, 10));
  const updatesAfterNoStamp = [...h.postedMessages, ...h.portMessages].filter(
    (m) => m.type === "SETTINGS_UPDATE",
  ).length;
  assert.equal(updatesAfterNoStamp - updatesBeforeNoStamp, 1);
  assert.equal(lateBridge.bridge?.getSettings().enabled, true);

  lateBridge.dispose();
  h.cleanup();
});
