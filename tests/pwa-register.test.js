import assert from "node:assert/strict";
import { createPwaController } from "../src/pwa/pwa-register.js";

function createEventTarget() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    emit(type, event = {}) {
      for (const fn of listeners.get(type) ?? []) {
        fn(event);
      }
    },
    listenerCount(type) {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

function createFakeEnv(options = {}) {
  const winTarget = createEventTarget();
  const displayModeTarget = createEventTarget();
  const swTarget = createEventTarget();
  const regTarget = createEventTarget();
  const workerMessages = [];

  const displayModeQuery = {
    matches: Boolean(options.standaloneMedia),
    addEventListener: displayModeTarget.addEventListener,
    removeEventListener: displayModeTarget.removeEventListener,
    emitChange(matches) {
      displayModeQuery.matches = matches;
      displayModeTarget.emit("change", { matches });
    },
  };

  const registration = {
    active: options.active ?? null,
    waiting: options.waiting ?? null,
    installing: null,
    addEventListener: regTarget.addEventListener,
    removeEventListener: regTarget.removeEventListener,
    emitUpdateFound(worker) {
      registration.installing = worker;
      regTarget.emit("updatefound");
    },
  };

  const windowObj = {
    addEventListener: winTarget.addEventListener,
    removeEventListener: winTarget.removeEventListener,
    matchMedia: () => displayModeQuery,
    emit: winTarget.emit,
    listenerCount: winTarget.listenerCount,
  };

  const swContainer = {
    controller: options.controller ?? null,
    addEventListener: swTarget.addEventListener,
    removeEventListener: swTarget.removeEventListener,
    emit: swTarget.emit,
    listenerCount: swTarget.listenerCount,
    registerCalls: [],
    async register(url, opts) {
      swContainer.registerCalls.push({ url, opts });
      if (options.registerError) throw options.registerError;
      return registration;
    },
  };

  const navigatorObj = {
    onLine: options.onLine ?? true,
    standalone: Boolean(options.appleStandalone),
    serviceWorker: options.disableSw ? undefined : swContainer,
  };

  let reloadCount = 0;
  const states = [];
  const controller = createPwaController({
    windowObj,
    navigatorObj,
    swUrl: options.swUrl,
    scope: options.scope,
    onStateChange: (s) => states.push(s),
    reloadFn: () => {
      reloadCount++;
    },
  });

  function createFakeWorker() {
    const wt = createEventTarget();
    const worker = {
      state: "installing",
      addEventListener: wt.addEventListener,
      removeEventListener: wt.removeEventListener,
      postMessage(msg) {
        workerMessages.push(msg);
      },
      setState(next) {
        worker.state = next;
        wt.emit("statechange");
      },
    };
    return worker;
  }

  return {
    controller,
    windowObj,
    navigatorObj,
    swContainer,
    registration,
    displayModeQuery,
    states,
    workerMessages,
    getReloadCount: () => reloadCount,
    createFakeWorker,
  };
}

Deno.test("createPwaController registers ./sw.js with relative scope and marks first install offlineReady without reloading", async () => {
  const env = createFakeEnv();
  const res = await env.controller.init();

  assert.equal(res.ok, true);
  assert.deepEqual(env.swContainer.registerCalls, [
    { url: "./sw.js", opts: { scope: "./", updateViaCache: "none" } },
  ]);
  assert.equal(env.controller.getState().registered, true);
  assert.equal(env.controller.getState().offlineReady, false);

  const firstWorker = env.createFakeWorker();
  env.registration.emitUpdateFound(firstWorker);
  firstWorker.setState("installed");

  assert.equal(env.controller.getState().offlineReady, true);
  assert.equal(env.controller.getState().updateAvailable, false);

  env.swContainer.emit("controllerchange");
  assert.equal(env.getReloadCount(), 0, "First-install controllerchange must not reload the page");
});

Deno.test("createPwaController preserves updateViaCache none with custom swUrl and scope", async () => {
  const env = createFakeEnv({ swUrl: "./custom-sw.js", scope: "./sub/" });
  const res = await env.controller.init();

  assert.equal(res.ok, true);
  assert.deepEqual(env.swContainer.registerCalls, [
    { url: "./custom-sw.js", opts: { scope: "./sub/", updateViaCache: "none" } },
  ]);
});

Deno.test("createPwaController detects waiting and newly installed updates and reloads once on applyUpdate", async () => {
  const env = createFakeEnv({ controller: {} });
  const waitingWorker = env.createFakeWorker();
  env.registration.waiting = waitingWorker;

  await env.controller.init();
  assert.equal(env.controller.getState().updateAvailable, true);

  assert.equal(env.controller.applyUpdate(), true);
  assert.deepEqual(env.workerMessages, [{ type: "SKIP_WAITING" }]);

  env.swContainer.emit("controllerchange");
  env.swContainer.emit("controllerchange");
  assert.equal(env.getReloadCount(), 1, "Duplicate controllerchange events must only reload once");
});

Deno.test("createPwaController reports offlineReady immediately when registration is already active", async () => {
  const env = createFakeEnv({ active: {} });
  await env.controller.init();

  assert.equal(env.controller.getState().registered, true);
  assert.equal(env.controller.getState().offlineReady, true);
  assert.equal(env.controller.getState().updateAvailable, false);
});

Deno.test("createPwaController marks updateAvailable on updatefound when a controller already exists", async () => {
  const env = createFakeEnv({ controller: {} });
  await env.controller.init();

  const nextWorker = env.createFakeWorker();
  env.registration.emitUpdateFound(nextWorker);
  nextWorker.setState("installed");

  assert.equal(env.controller.getState().updateAvailable, true);
  assert.equal(env.controller.getState().offlineReady, true);
});

Deno.test("createPwaController captures beforeinstallprompt, handles accepted/dismissed/double-click, and appinstalled", async () => {
  const env = createFakeEnv();
  await env.controller.init();

  assert.deepEqual(await env.controller.promptInstall(), { outcome: "unavailable" });

  let prevented = false;
  let promptCalls = 0;
  env.windowObj.emit("beforeinstallprompt", {
    preventDefault() {
      prevented = true;
    },
    async prompt() {
      promptCalls++;
    },
    userChoice: Promise.resolve({ outcome: "accepted" }),
  });

  assert.equal(prevented, true);
  assert.equal(env.controller.getState().canInstall, true);

  assert.deepEqual(await env.controller.promptInstall(), { outcome: "accepted" });
  assert.equal(promptCalls, 1);
  assert.equal(env.controller.getState().canInstall, false);
  assert.deepEqual(await env.controller.promptInstall(), { outcome: "unavailable" });

  env.windowObj.emit("appinstalled");
  assert.equal(env.controller.getState().isStandalone, true);
  assert.equal(env.controller.getState().canInstall, false);
});

Deno.test("createPwaController returns unavailable if install prompt throws and handles dismissed outcome", async () => {
  const env = createFakeEnv();
  await env.controller.init();

  env.windowObj.emit("beforeinstallprompt", {
    preventDefault() {},
    async prompt() {},
    userChoice: Promise.resolve({ outcome: "dismissed" }),
  });
  assert.deepEqual(await env.controller.promptInstall(), { outcome: "dismissed" });

  env.windowObj.emit("beforeinstallprompt", {
    preventDefault() {},
    async prompt() {
      throw new Error("prompt rejected");
    },
    userChoice: Promise.resolve({ outcome: "accepted" }),
  });
  assert.deepEqual(await env.controller.promptInstall(), { outcome: "unavailable" });
});

Deno.test("createPwaController tracks standalone mode, online/offline events, and cleans up listeners on destroy", async () => {
  const env = createFakeEnv({ appleStandalone: true, onLine: false });
  await env.controller.init();

  assert.equal(env.controller.getState().isStandalone, true);
  assert.equal(env.controller.getState().isOnline, false);

  env.windowObj.emit("online");
  assert.equal(env.controller.getState().isOnline, true);

  env.windowObj.emit("offline");
  assert.equal(env.controller.getState().isOnline, false);

  env.displayModeQuery.emitChange(false);
  assert.equal(env.controller.getState().isStandalone, false);

  env.controller.destroy();
  assert.equal(env.windowObj.listenerCount("beforeinstallprompt"), 0);
  assert.equal(env.windowObj.listenerCount("online"), 0);
  assert.equal(env.windowObj.listenerCount("offline"), 0);
  assert.equal(env.swContainer.listenerCount("controllerchange"), 0);
});

Deno.test("createPwaController no-ops gracefully when serviceWorker is unsupported or registration fails", async () => {
  const unsupported = createFakeEnv({ disableSw: true });
  assert.equal(unsupported.controller.getState().supported, false);
  assert.deepEqual(await unsupported.controller.init(), { ok: false, reason: "unsupported" });
  assert.equal(unsupported.controller.applyUpdate(), false);

  const failed = createFakeEnv({ registerError: new Error("private mode") });
  const res = await failed.controller.init();
  assert.equal(res.ok, false);
  assert.equal(failed.controller.getState().registered, false);
  assert.equal(failed.controller.applyUpdate(), false);
});
