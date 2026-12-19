function detectStandalone(windowObj, navigatorObj) {
  const mediaMatches = Boolean(windowObj?.matchMedia?.("(display-mode: standalone)")?.matches);
  return mediaMatches || navigatorObj?.standalone === true;
}

export function createPwaController(options = {}) {
  const windowObj = options.windowObj ?? (typeof window !== "undefined" ? window : null);
  const navigatorObj = options.navigatorObj ?? (typeof navigator !== "undefined" ? navigator : null);
  const swUrl = options.swUrl ?? "./sw.js";
  const scope = options.scope ?? "./";
  const onStateChange = typeof options.onStateChange === "function" ? options.onStateChange : null;
  const reloadFn = typeof options.reloadFn === "function"
    ? options.reloadFn
    : () => windowObj?.location?.reload?.();

  const swContainer = navigatorObj?.serviceWorker ?? null;
  const supported = Boolean(swContainer && typeof swContainer.register === "function");

  const state = {
    supported,
    registered: false,
    offlineReady: false,
    updateAvailable: false,
    canInstall: false,
    isStandalone: detectStandalone(windowObj, navigatorObj),
    isOnline: typeof navigatorObj?.onLine === "boolean" ? navigatorObj.onLine : true,
  };

  let initPromise = null;
  let destroyed = false;
  let deferredPrompt = null;
  let promptInFlight = false;
  let registration = null;
  let installingWorker = null;
  let updatePending = false;
  let reloading = false;
  let displayModeQuery = null;

  function emit() {
    if (!destroyed && onStateChange) {
      onStateChange({ ...state });
    }
  }

  function handleBeforeInstallPrompt(event) {
    event?.preventDefault?.();
    deferredPrompt = event;
    state.canInstall = !state.isStandalone;
    emit();
  }

  function handleAppInstalled() {
    deferredPrompt = null;
    state.canInstall = false;
    state.isStandalone = true;
    emit();
  }

  function handleOnline() {
    state.isOnline = true;
    emit();
  }

  function handleOffline() {
    state.isOnline = false;
    emit();
  }

  function handleDisplayModeChange(event) {
    state.isStandalone = Boolean(event?.matches);
    if (state.isStandalone) {
      deferredPrompt = null;
      state.canInstall = false;
    }
    emit();
  }

  function handleControllerChange() {
    // Only reload after an explicit user-triggered update to avoid flashing on first install.
    if (!updatePending || reloading) return;
    reloading = true;
    reloadFn();
  }

  function detachInstallingWorker() {
    if (installingWorker) {
      installingWorker.removeEventListener?.("statechange", handleWorkerStateChange);
      installingWorker = null;
    }
  }

  function handleWorkerStateChange() {
    const worker = installingWorker;
    if (!worker || (worker.state !== "installed" && worker.state !== "activated")) return;
    if (worker.state === "installed" && swContainer?.controller) {
      state.updateAvailable = true;
      state.offlineReady = true;
    } else {
      state.offlineReady = true;
    }
    emit();
  }

  function handleUpdateFound() {
    detachInstallingWorker();
    const nextWorker = registration?.installing ?? null;
    if (!nextWorker) return;
    installingWorker = nextWorker;
    nextWorker.addEventListener?.("statechange", handleWorkerStateChange);
  }

  async function init() {
    if (destroyed) return { ok: false, reason: "destroyed" };
    if (initPromise) return initPromise;

    initPromise = (async () => {
      windowObj?.addEventListener?.("beforeinstallprompt", handleBeforeInstallPrompt);
      windowObj?.addEventListener?.("appinstalled", handleAppInstalled);
      windowObj?.addEventListener?.("online", handleOnline);
      windowObj?.addEventListener?.("offline", handleOffline);

      displayModeQuery = windowObj?.matchMedia?.("(display-mode: standalone)") ?? null;
      if (typeof displayModeQuery?.addEventListener === "function") {
        displayModeQuery.addEventListener("change", handleDisplayModeChange);
      }

      emit();

      if (!supported) {
        return { ok: false, reason: "unsupported" };
      }

      swContainer.addEventListener?.("controllerchange", handleControllerChange);

      try {
        const reg = await swContainer.register(swUrl, { scope, updateViaCache: "none" });
        if (destroyed) return { ok: false, reason: "destroyed" };
        registration = reg;
        state.registered = true;

        if (reg?.active) {
          state.offlineReady = true;
        }
        if (reg?.waiting) {
          state.updateAvailable = true;
          state.offlineReady = true;
        }

        reg?.addEventListener?.("updatefound", handleUpdateFound);
        emit();
        return { ok: true, registration: reg };
      } catch (err) {
        state.registered = false;
        emit();
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    })();

    return initPromise;
  }

  async function promptInstall() {
    if (!deferredPrompt || promptInFlight || destroyed) {
      return { outcome: "unavailable" };
    }
    const evt = deferredPrompt;
    deferredPrompt = null;
    promptInFlight = true;
    state.canInstall = false;
    emit();

    try {
      await evt.prompt();
      const choice = await evt.userChoice;
      return { outcome: choice?.outcome === "accepted" ? "accepted" : "dismissed" };
    } catch {
      return { outcome: "unavailable" };
    } finally {
      promptInFlight = false;
    }
  }

  function applyUpdate() {
    const waiting = registration?.waiting ?? null;
    if (!waiting || destroyed) return false;
    updatePending = true;
    waiting.postMessage({ type: "SKIP_WAITING" });
    return true;
  }

  function getState() {
    return { ...state };
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    deferredPrompt = null;

    windowObj?.removeEventListener?.("beforeinstallprompt", handleBeforeInstallPrompt);
    windowObj?.removeEventListener?.("appinstalled", handleAppInstalled);
    windowObj?.removeEventListener?.("online", handleOnline);
    windowObj?.removeEventListener?.("offline", handleOffline);

    if (typeof displayModeQuery?.removeEventListener === "function") {
      displayModeQuery.removeEventListener("change", handleDisplayModeChange);
    }
    displayModeQuery = null;

    swContainer?.removeEventListener?.("controllerchange", handleControllerChange);
    registration?.removeEventListener?.("updatefound", handleUpdateFound);
    detachInstallingWorker();
    registration = null;
  }

  return {
    init,
    promptInstall,
    applyUpdate,
    getState,
    destroy,
  };
}
