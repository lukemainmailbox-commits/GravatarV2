import { createPwaController } from "./pwa-register.js";
import {
  STORE_LISTINGS,
  detectBrowserTarget,
  resolveStoreAction,
} from "./site-config.js";

function resolveNavPageId(pathname) {
  const raw = typeof pathname === "string" ? pathname : "";
  const file = raw.split("/").filter(Boolean).pop() || "index.html";
  if (file === "docs.html") return "docs";
  if (file === "privacy.html") return "privacy";
  return "index";
}

export function markActiveNavLink(options = {}) {
  const doc = options.documentObj ?? (typeof document !== "undefined" ? document : null);
  const pathname =
    options.pathname ?? (typeof location !== "undefined" ? location.pathname : "/");
  const activePage = resolveNavPageId(pathname);

  const links = doc?.querySelectorAll?.("[data-nav-page]") ?? [];
  for (const link of links) {
    const page = link.dataset?.navPage || link.getAttribute?.("data-nav-page") || "";
    const isActive = page === activePage;
    if (isActive) {
      link.setAttribute?.("aria-current", "page");
      link.classList?.add?.("active");
    } else {
      link.removeAttribute?.("aria-current");
      link.classList?.remove?.("active");
    }
  }

  return activePage;
}

function clearChildren(el) {
  if (typeof el.replaceChildren === "function") {
    el.replaceChildren();
  } else {
    el.textContent = "";
  }
}

export function renderInstallCards(options = {}) {
  const doc = options.documentObj ?? (typeof document !== "undefined" ? document : null);
  const container = options.container ?? null;
  const heroCta = options.heroCta ?? null;
  const listings = Array.isArray(options.listings) ? options.listings : STORE_LISTINGS;
  const nav = options.navigatorObj ?? (typeof navigator !== "undefined" ? navigator : null);
  const target = detectBrowserTarget(nav);

  if (!doc || typeof doc.createElement !== "function" || !container) {
    return { target, rendered: false };
  }

  clearChildren(container);

  let recommendedListing = null;
  let recommendedAction = null;

  for (const listing of listings) {
    const action = resolveStoreAction(listing);
    const isRecommended = target !== "unknown" && listing.id === target;
    if (isRecommended) {
      recommendedListing = listing;
      recommendedAction = action;
    }

    const card = doc.createElement("article");
    card.setAttribute("class", isRecommended ? "install-card is-recommended" : "install-card");
    card.setAttribute("data-store-id", listing.id);
    if (isRecommended) {
      card.setAttribute("data-recommended", "true");
    }

    const topRow = doc.createElement("div");
    topRow.setAttribute("class", "install-card-head");

    const title = doc.createElement("h3");
    title.textContent = listing.name;
    topRow.appendChild(title);

    const badges = doc.createElement("div");
    badges.setAttribute("class", "install-badges");

    if (isRecommended) {
      const recBadge = doc.createElement("span");
      recBadge.setAttribute("class", "badge badge-recommended");
      recBadge.textContent = "Recommended";
      badges.appendChild(recBadge);
    }

    if (action.badge) {
      const statusBadge = doc.createElement("span");
      statusBadge.setAttribute("class", "badge badge-soon");
      statusBadge.textContent = action.badge;
      badges.appendChild(statusBadge);
    } else {
      const liveBadge = doc.createElement("span");
      liveBadge.setAttribute("class", "badge badge-live");
      liveBadge.textContent = "Available";
      badges.appendChild(liveBadge);
    }

    topRow.appendChild(badges);
    card.appendChild(topRow);

    const meta = doc.createElement("p");
    meta.setAttribute("class", "install-card-meta");
    meta.textContent = `${listing.browsers} · ${listing.minVersion} · ${listing.price}`;
    card.appendChild(meta);

    const hint = doc.createElement("p");
    hint.setAttribute("class", "install-card-hint");
    hint.textContent = listing.installHint;
    card.appendChild(hint);

    const link = doc.createElement("a");
    link.setAttribute("class", isRecommended ? "btn btn-primary" : "btn btn-secondary");
    link.setAttribute("href", action.href);
    if (action.external) {
      link.setAttribute("target", "_blank");
      link.setAttribute("rel", "noopener noreferrer");
    }
    link.textContent = action.label;
    card.appendChild(link);

    container.appendChild(card);
  }

  if (heroCta) {
    if (recommendedListing && recommendedAction && recommendedAction.external) {
      heroCta.setAttribute("href", recommendedAction.href);
      heroCta.setAttribute("target", "_blank");
      heroCta.setAttribute("rel", "noopener noreferrer");
      heroCta.textContent = `Install for ${recommendedListing.name}`;
    } else if (recommendedListing) {
      heroCta.setAttribute("href", "#install");
      heroCta.removeAttribute?.("target");
      heroCta.removeAttribute?.("rel");
      heroCta.textContent = `Install Extension (${recommendedListing.browsers.split(",")[0]})`;
    } else {
      heroCta.setAttribute("href", "#install");
      heroCta.removeAttribute?.("target");
      heroCta.removeAttribute?.("rel");
      heroCta.textContent = "Install Extension";
    }
  }

  return { target, rendered: true };
}

export function wireSitePwaHeader(options = {}) {
  const offlineBadge = options.offlineBadge ?? null;
  const installBtn = options.installBtn ?? null;
  const updateBtn = options.updateBtn ?? null;
  const announce = typeof options.announce === "function" ? options.announce : () => {};
  const nav = options.navigatorObj ?? (typeof navigator !== "undefined" ? navigator : null);
  const createController =
    typeof options.createPwaControllerFn === "function"
      ? options.createPwaControllerFn
      : createPwaController;

  let prevState = {
    offlineReady: false,
    updateAvailable: false,
    isStandalone: false,
    isOnline: nav?.onLine !== false,
  };

  const controller = createController({
    windowObj: options.windowObj,
    navigatorObj: nav,
    swUrl: options.swUrl,
    scope: options.scope,
    onStateChange: (state) => {
      if (offlineBadge) {
        if (!state.isOnline) {
          offlineBadge.hidden = false;
          offlineBadge.textContent = "Offline";
          offlineBadge.classList?.add?.("is-offline");
          offlineBadge.classList?.remove?.("ready");
        } else if (state.offlineReady) {
          offlineBadge.hidden = false;
          offlineBadge.textContent = "Offline ready";
          offlineBadge.classList?.add?.("ready");
          offlineBadge.classList?.remove?.("is-offline");
        } else {
          offlineBadge.hidden = true;
          offlineBadge.classList?.remove?.("is-offline", "ready");
        }
      }

      if (installBtn) {
        installBtn.hidden = !state.canInstall || state.isStandalone;
      }
      if (updateBtn) {
        updateBtn.hidden = !state.updateAvailable;
      }

      if (state.updateAvailable && !prevState.updateAvailable) {
        announce("App update available");
      } else if (state.offlineReady && !prevState.offlineReady) {
        announce("App ready for offline use");
      }
      if (state.isStandalone && !prevState.isStandalone) {
        announce("App installed");
      }
      if (state.isOnline !== prevState.isOnline) {
        announce(state.isOnline ? "Back online" : "Offline mode active");
      }

      prevState = state;
    },
  });

  const handleInstallClick = async () => {
    await controller.promptInstall();
  };

  const handleUpdateClick = () => {
    controller.applyUpdate();
  };

  installBtn?.addEventListener?.("click", handleInstallClick);
  updateBtn?.addEventListener?.("click", handleUpdateClick);

  return {
    controller,
    init: () => controller.init(),
    destroy() {
      installBtn?.removeEventListener?.("click", handleInstallClick);
      updateBtn?.removeEventListener?.("click", handleUpdateClick);
      controller.destroy();
    },
  };
}
