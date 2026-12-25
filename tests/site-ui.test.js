import assert from "node:assert/strict";
import { markActiveNavLink, renderInstallCards, wireSitePwaHeader } from "../src/pwa/site-ui.js";

function createClassList() {
  const set = new Set();
  return {
    add(...names) {
      for (const n of names) if (n) set.add(n);
    },
    remove(...names) {
      for (const n of names) set.delete(n);
    },
    toggle(name, force) {
      if (force === undefined) {
        if (set.has(name)) {
          set.delete(name);
          return false;
        }
        set.add(name);
        return true;
      }
      if (force) {
        set.add(name);
        return true;
      }
      set.delete(name);
      return false;
    },
    contains(name) {
      return set.has(name);
    },
  };
}

function createMockElement(tagName, attrs = {}) {
  const attributes = new Map(Object.entries(attrs));
  const listeners = new Map();
  const classList = createClassList();
  const el = {
    tagName: tagName.toUpperCase(),
    className: "",
    textContent: "",
    hidden: false,
    href: "",
    target: "",
    rel: "",
    type: "",
    dataset: {},
    children: [],
    classList,
    setAttribute(name, value) {
      const str = String(value);
      attributes.set(name, str);
      if (name === "class") {
        str.split(/\s+/).filter(Boolean).forEach((c) => classList.add(c));
      } else if (name.startsWith("data-")) {
        const key = name
          .slice(5)
          .replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        el.dataset[key] = str;
      } else if (name === "href") {
        el.href = str;
      } else if (name === "target") {
        el.target = str;
      } else if (name === "rel") {
        el.rel = str;
      } else if (name === "type") {
        el.type = str;
      }
    },
    getAttribute(name) {
      return attributes.has(name) ? attributes.get(name) : null;
    },
    removeAttribute(name) {
      attributes.delete(name);
      if (name.startsWith("data-")) {
        const key = name
          .slice(5)
          .replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        delete el.dataset[key];
      }
    },
    appendChild(child) {
      el.children.push(child);
      return child;
    },
    replaceChildren(...nodes) {
      el.children = [...nodes];
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    click() {
      for (const fn of listeners.get("click") ?? []) {
        fn({ preventDefault() {} });
      }
    },
    listenerCount(type) {
      return listeners.get(type)?.size ?? 0;
    },
    set innerHTML(_val) {
      throw new Error("Unsafe innerHTML mutation is forbidden in site-ui.js");
    },
  };
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, v);
  }
  return el;
}

function collectText(node) {
  if (!node) return "";
  let out = node.textContent || "";
  for (const child of node.children || []) {
    out += " " + collectText(child);
  }
  return out.trim();
}

function findAll(node, predicate, out = []) {
  if (!node) return out;
  if (predicate(node)) out.push(node);
  for (const child of node.children || []) {
    findAll(child, predicate, out);
  }
  return out;
}

Deno.test("markActiveNavLink highlights matching page link across root and subpath URLs", () => {
  const cases = [
    { pathname: "/", expected: "index" },
    { pathname: "/index.html", expected: "index" },
    { pathname: "/Shader-Avatar-Manager/", expected: "index" },
    { pathname: "/Shader-Avatar-Manager/docs.html", expected: "docs" },
    { pathname: "/Shader-Avatar-Manager/privacy.html", expected: "privacy" },
  ];

  for (const testCase of cases) {
    const links = [
      createMockElement("a", { "data-nav-page": "index" }),
      createMockElement("a", { "data-nav-page": "docs" }),
      createMockElement("a", { "data-nav-page": "privacy" }),
    ];
    links[0].setAttribute("aria-current", "page");
    links[0].classList.add("active");

    const documentObj = {
      querySelectorAll(sel) {
        return sel === "[data-nav-page]" ? links : [];
      },
    };

    const matched = markActiveNavLink({
      documentObj,
      pathname: testCase.pathname,
    });
    assert.equal(matched, testCase.expected);

    for (const link of links) {
      const isExpected = link.dataset.navPage === testCase.expected;
      assert.equal(link.getAttribute("aria-current"), isExpected ? "page" : null);
      assert.equal(link.classList.contains("active"), isExpected);
    }
  }
});

Deno.test("markActiveNavLink safely handles missing document or nav links", () => {
  assert.equal(markActiveNavLink({ documentObj: null, pathname: "/docs.html" }), "docs");
  assert.equal(
    markActiveNavLink({
      documentObj: { querySelectorAll: () => [] },
      pathname: "/privacy.html",
    }),
    "privacy",
  );
});

Deno.test("renderInstallCards renders all 4 marketplaces, highlights detected browser, and avoids innerHTML", () => {
  const container = createMockElement("div", { id: "install-cards" });
  const heroCta = createMockElement("a", { id: "hero-install-cta" });
  const documentObj = {
    createElement: (tag) => createMockElement(tag),
  };

  const listings = [
    {
      id: "chrome",
      name: "Chrome Web Store",
      browsers: "Chrome, Brave, Arc, Opera, Vivaldi",
      status: "coming-soon",
      price: "Free",
      url: "",
      minVersion: "Chrome 111+",
      installHint: "Install free from the Chrome Web Store.",
    },
    {
      id: "firefox",
      name: "Firefox Add-ons (AMO)",
      browsers: "Firefox 140+",
      status: "live",
      price: "Free",
      url: "https://addons.mozilla.org/en-US/firefox/addon/shader-avatar/",
      minVersion: "Firefox 140+",
      installHint: "Install from AMO.",
    },
    {
      id: "safari",
      name: "Apple App Store (Safari)",
      browsers: "Safari 16.4+",
      status: "coming-soon",
      price: "Free",
      url: "",
      minVersion: "Safari 16.4+",
      installHint: "Install free from the Apple App Store.",
    },
    {
      id: "edge",
      name: "Microsoft Edge Add-ons",
      browsers: "Microsoft Edge",
      status: "coming-soon",
      price: "Free",
      url: "",
      minVersion: "Edge 111+",
      installHint: "Install free from Microsoft Edge Add-ons.",
    },
  ];

  const result = renderInstallCards({
    container,
    heroCta,
    documentObj,
    listings,
    navigatorObj: {
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 14.5; rv:140.0) Gecko/20100101 Firefox/140.0",
    },
  });

  assert.equal(result.target, "firefox");
  assert.equal(container.children.length, 4);

  const recommended = container.children.filter(
    (card) => card.getAttribute("data-recommended") === "true",
  );
  assert.equal(recommended.length, 1);
  assert.equal(recommended[0].getAttribute("data-store-id"), "firefox");
  assert.equal(recommended[0].classList.contains("is-recommended"), true);
  assert.match(collectText(recommended[0]), /Recommended/i);

  const ffLink = findAll(recommended[0], (n) => n.tagName === "A")[0];
  assert.equal(ffLink.href, "https://addons.mozilla.org/en-US/firefox/addon/shader-avatar/");
  assert.equal(ffLink.target, "_blank");
  assert.equal(ffLink.rel, "noopener noreferrer");

  assert.equal(heroCta.href, "https://addons.mozilla.org/en-US/firefox/addon/shader-avatar/");
  assert.equal(heroCta.target, "_blank");
  assert.equal(heroCta.rel, "noopener noreferrer");
  assert.match(heroCta.textContent, /Firefox Add-ons/i);

  const comingSoonCard = container.children.find(
    (card) => card.getAttribute("data-store-id") === "chrome",
  );
  assert.match(collectText(comingSoonCard), /Coming Soon/i);
  const chromeLink = findAll(comingSoonCard, (n) => n.tagName === "A")[0];
  assert.equal(chromeLink.href, "./docs.html#browsers");
  assert.equal(chromeLink.target, "");
});

Deno.test("renderInstallCards handles unknown browser target and missing DOM containers safely", () => {
  const container = createMockElement("div", { id: "install-cards" });
  const heroCta = createMockElement("a", { id: "hero-install-cta" });
  const documentObj = {
    createElement: (tag) => createMockElement(tag),
  };

  const result = renderInstallCards({
    container,
    heroCta,
    documentObj,
    navigatorObj: { userAgent: "UnknownAgent/1.0" },
  });

  assert.equal(result.target, "unknown");
  assert.equal(container.children.length, 4);
  for (const card of container.children) {
    assert.equal(card.getAttribute("data-recommended"), null);
    assert.equal(card.classList.contains("is-recommended"), false);
  }
  assert.equal(heroCta.href, "#install");

  assert.equal(
    renderInstallCards({ container: null, heroCta: null, documentObj: null }).rendered,
    false,
  );
});

Deno.test("wireSitePwaHeader updates badge, buttons, announcements, and click handlers cleanly", async () => {
  const offlineBadge = createMockElement("span", { id: "offline-badge" });
  offlineBadge.hidden = true;
  const installBtn = createMockElement("button", { id: "install-btn" });
  installBtn.hidden = true;
  const updateBtn = createMockElement("button", { id: "update-btn" });
  updateBtn.hidden = true;

  const announcements = [];
  let onStateChangeCb = null;
  let promptCalls = 0;
  let updateCalls = 0;
  let destroyCalls = 0;
  let initCalls = 0;

  const fakeController = {
    async init() {
      initCalls++;
      return { ok: true };
    },
    async promptInstall() {
      promptCalls++;
      return { outcome: "unavailable" };
    },
    applyUpdate() {
      updateCalls++;
      return true;
    },
    getState() {
      return {};
    },
    destroy() {
      destroyCalls++;
    },
  };

  const wire = wireSitePwaHeader({
    offlineBadge,
    installBtn,
    updateBtn,
    announce: (msg) => announcements.push(msg),
    navigatorObj: { onLine: true },
    createPwaControllerFn: (opts) => {
      onStateChangeCb = opts.onStateChange;
      return fakeController;
    },
  });

  await wire.init();
  assert.equal(initCalls, 1);

  onStateChangeCb({
    offlineReady: true,
    updateAvailable: false,
    canInstall: true,
    isStandalone: false,
    isOnline: true,
  });
  assert.equal(offlineBadge.hidden, false);
  assert.equal(offlineBadge.textContent, "Offline ready");
  assert.equal(offlineBadge.classList.contains("ready"), true);
  assert.equal(installBtn.hidden, false);
  assert.equal(updateBtn.hidden, true);
  assert.ok(announcements.includes("App ready for offline use"));

  onStateChangeCb({
    offlineReady: true,
    updateAvailable: true,
    canInstall: false,
    isStandalone: true,
    isOnline: false,
  });
  assert.equal(offlineBadge.textContent, "Offline");
  assert.equal(offlineBadge.classList.contains("is-offline"), true);
  assert.equal(installBtn.hidden, true);
  assert.equal(updateBtn.hidden, false);
  assert.ok(announcements.includes("App update available"));
  assert.ok(announcements.includes("App installed"));
  assert.ok(announcements.includes("Offline mode active"));

  onStateChangeCb({
    offlineReady: true,
    updateAvailable: true,
    canInstall: false,
    isStandalone: true,
    isOnline: true,
  });
  assert.ok(announcements.includes("Back online"));

  installBtn.click();
  updateBtn.click();
  assert.equal(promptCalls, 1);
  assert.equal(updateCalls, 1);

  wire.destroy();
  assert.equal(destroyCalls, 1);
  assert.equal(installBtn.listenerCount("click"), 0);
  assert.equal(updateBtn.listenerCount("click"), 0);
});

Deno.test("wireSitePwaHeader tolerates missing header elements without throwing", async () => {
  let destroyed = false;
  const wire = wireSitePwaHeader({
    offlineBadge: null,
    installBtn: null,
    updateBtn: null,
    createPwaControllerFn: (opts) => ({
      async init() {
        opts.onStateChange({
          offlineReady: true,
          updateAvailable: true,
          canInstall: true,
          isStandalone: false,
          isOnline: false,
        });
        return { ok: true };
      },
      async promptInstall() {
        return { outcome: "unavailable" };
      },
      applyUpdate() {
        return false;
      },
      getState() {
        return {};
      },
      destroy() {
        destroyed = true;
      },
    }),
  });

  await wire.init();
  wire.destroy();
  assert.equal(destroyed, true);
});
