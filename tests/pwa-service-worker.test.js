import assert from "node:assert/strict";

const SW_URL = new URL("../src/pwa/sw.js", import.meta.url);
const SW_SRC = await Deno.readTextFile(SW_URL);

function createMockCacheStorage(initial = {}) {
  const store = new Map();
  for (const [name, entries] of Object.entries(initial)) {
    const map = new Map();
    for (const [key, res] of Object.entries(entries)) {
      map.set(key, res);
    }
    store.set(name, map);
  }

  const addedRequests = [];
  const deletedCaches = [];

  function wrapCache(name) {
    if (!store.has(name)) store.set(name, new Map());
    const map = store.get(name);
    return {
      async addAll(requests) {
        for (const req of requests) {
          addedRequests.push(req);
          const url = typeof req === "string" ? req : req.url;
          map.set(url, new Response(`cached:${url}`, { status: 200 }));
        }
      },
      async match(request, options = {}) {
        const urlStr = typeof request === "string" ? request : request.url;
        if (map.has(urlStr)) return map.get(urlStr).clone();
        if (options.ignoreSearch) {
          const target = new URL(urlStr);
          target.search = "";
          target.hash = "";
          for (const [key, value] of map.entries()) {
            const candidate = new URL(key);
            candidate.search = "";
            candidate.hash = "";
            if (candidate.href === target.href) return value.clone();
          }
        }
        return undefined;
      },
      async put(request, response) {
        const urlStr = typeof request === "string" ? request : request.url;
        map.set(urlStr, response);
      },
    };
  }

  return {
    store,
    addedRequests,
    deletedCaches,
    api: {
      async open(name) {
        return wrapCache(name);
      },
      async keys() {
        return Array.from(store.keys());
      },
      async delete(name) {
        deletedCaches.push(name);
        return store.delete(name);
      },
    },
  };
}

function createSwHarness(options = {}) {
  const scope = options.scope ?? "https://example.com/shaders/";
  const listeners = new Map();
  let skipWaitingCalls = 0;
  let claimCalls = 0;
  const fetchCalls = [];

  const mockCaches = createMockCacheStorage(options.initialCaches);

  const selfObj = {
    location: new URL("sw.js", scope),
    registration: {
      scope,
      active: options.hasActiveWorker ? {} : null,
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    async skipWaiting() {
      skipWaitingCalls++;
    },
    clients: {
      async claim() {
        claimCalls++;
      },
    },
  };

  async function fakeFetch(request) {
    const urlStr = typeof request === "string" ? request : request.url;
    fetchCalls.push(urlStr);
    if (options.fetchImpl) return options.fetchImpl(request);
    return new Response(`net:${urlStr}`, { status: 200 });
  }

  class MockRequest {
    constructor(input, init = {}) {
      this.url = typeof input === "string" ? input : input.url;
      this.method = init.method ?? "GET";
      this.mode = init.mode ?? "cors";
      this.cache = init.cache ?? "default";
    }
  }

  class MockResponse extends Response {
    constructor(body, init = {}) {
      super(body, init);
      this._type = init.type ?? "basic";
      this._redirected = Boolean(init.redirected);
    }
    get type() {
      return this._type;
    }
    get redirected() {
      return this._redirected;
    }
    clone() {
      const cloned = new MockResponse("cloned", {
        status: this.status,
        statusText: this.statusText,
        headers: this.headers,
        type: this._type,
        redirected: this._redirected,
      });
      return cloned;
    }
  }

  const runSw = new Function("self", "caches", "fetch", "Request", "Response", "URL", SW_SRC);
  runSw(selfObj, mockCaches.api, fakeFetch, MockRequest, MockResponse, URL);

  async function dispatch(type, extra = {}) {
    const waitPromises = [];
    let responded = null;
    const event = {
      ...extra,
      waitUntil(p) {
        waitPromises.push(Promise.resolve(p));
      },
      respondWith(p) {
        responded = Promise.resolve(p);
      },
    };
    for (const fn of listeners.get(type) ?? []) {
      fn(event);
    }
    await Promise.all(waitPromises);
    return {
      handled: responded !== null,
      response: responded ? await responded : null,
    };
  }

  return {
    scope,
    mockCaches,
    fetchCalls,
    getSkipWaitingCalls: () => skipWaitingCalls,
    getClaimCalls: () => claimCalls,
    dispatch,
    MockRequest,
    MockResponse,
  };
}

Deno.test("sw install precaches all assets against subpath scope with cache reload and skips waiting on first install", async () => {
  const h = createSwHarness({
    scope: "https://example.github.io/shaders/",
    hasActiveWorker: false,
  });

  await h.dispatch("install");

  assert.ok(h.mockCaches.addedRequests.length >= 16, "Expected full precache asset list");
  for (const req of h.mockCaches.addedRequests) {
    assert.ok(
      req.url.startsWith("https://example.github.io/shaders/"),
      `Unexpected precache URL: ${req.url}`,
    );
    assert.equal(req.cache, "reload", `Expected cache: "reload" for ${req.url}`);
  }
  assert.equal(h.getSkipWaitingCalls(), 1, "First install should call skipWaiting()");
});

Deno.test("sw install waits for activation when an active worker already exists", async () => {
  const h = createSwHarness({ hasActiveWorker: true });

  await h.dispatch("install");

  assert.equal(
    h.getSkipWaitingCalls(),
    0,
    "Update install must not call skipWaiting() automatically",
  );
});

Deno.test("sw activate prunes only stale shaders-pwa caches and claims clients", async () => {
  const versionMatch = SW_SRC.match(/const\s+CACHE_VERSION\s*=\s*["']([^"']+)["']/);
  assert.ok(versionMatch);
  const currentCache = `shaders-pwa-${versionMatch[1]}`;

  const h = createSwHarness({
    initialCaches: {
      "shaders-pwa-old000000000": {},
      [currentCache]: {},
      "other-app-v1": {},
    },
  });

  await h.dispatch("activate");

  assert.deepEqual(h.mockCaches.deletedCaches, ["shaders-pwa-old000000000"]);
  assert.equal(h.mockCaches.store.has(currentCache), true);
  assert.equal(h.mockCaches.store.has("other-app-v1"), true);
  assert.equal(h.getClaimCalls(), 1);
});

Deno.test("sw message handles SKIP_WAITING and ignores unknown payloads", async () => {
  const h = createSwHarness();

  await h.dispatch("message", { data: null });
  await h.dispatch("message", { data: { type: "OTHER" } });
  assert.equal(h.getSkipWaitingCalls(), 0);

  await h.dispatch("message", { data: { type: "SKIP_WAITING" } });
  assert.equal(h.getSkipWaitingCalls(), 1);
});

Deno.test("sw fetch serves cached assets and resolves offline navigations with query/hash to index.html", async () => {
  const scope = "https://example.com/shaders/";
  const h = createSwHarness({
    scope,
    fetchImpl: () => {
      throw new Error("offline");
    },
  });

  await h.dispatch("install");

  const assetRes = await h.dispatch("fetch", {
    request: new h.MockRequest(`${scope}src/audio-analysis.js`, { method: "GET", mode: "cors" }),
  });
  assert.equal(assetRes.handled, true);
  assert.equal(assetRes.response.status, 200);
  assert.equal(h.fetchCalls.length, 0);

  const navRes = await h.dispatch("fetch", {
    request: new h.MockRequest(`${scope}index.html?source=pwa#voice`, {
      method: "GET",
      mode: "navigate",
    }),
  });
  assert.equal(navRes.handled, true);
  assert.equal(navRes.response.status, 200);
  assert.equal(await navRes.response.text(), `cached:${scope}index.html`);
});

Deno.test("sw fetch returns 503 offline fallback when navigation misses both cache and network", async () => {
  const scope = "https://example.com/shaders/";
  const h = createSwHarness({
    scope,
    fetchImpl: () => {
      throw new Error("network down");
    },
  });

  const navRes = await h.dispatch("fetch", {
    request: new h.MockRequest(`${scope}index.html`, { method: "GET", mode: "navigate" }),
  });
  assert.equal(navRes.handled, true);
  assert.equal(navRes.response.status, 503);
});

Deno.test("sw fetch ignores POST, cross-origin, out-of-scope, and non-http schemes", async () => {
  const scope = "https://example.com/shaders/";
  const h = createSwHarness({ scope });

  for (
    const request of [
      new h.MockRequest(`${scope}index.html`, { method: "POST" }),
      new h.MockRequest("https://other.example/file.js", { method: "GET" }),
      new h.MockRequest("https://example.com/outside/file.js", { method: "GET" }),
      new h.MockRequest("chrome-extension://abc/page.js", { method: "GET" }),
      new h.MockRequest("blob:https://example.com/123", { method: "GET" }),
      new h.MockRequest("data:text/plain,hello", { method: "GET" }),
    ]
  ) {
    const res = await h.dispatch("fetch", { request });
    assert.equal(res.handled, false, `Expected SW to ignore ${request.method} ${request.url}`);
  }
});

Deno.test("sw fetch caches valid basic 200 responses and skips 404/500/opaque responses", async () => {
  const scope = "https://example.com/shaders/";
  const versionMatch = SW_SRC.match(/const\s+CACHE_VERSION\s*=\s*["']([^"']+)["']/);
  const currentCache = `shaders-pwa-${versionMatch[1]}`;

  const h = createSwHarness({
    scope,
    fetchImpl: (req) => {
      if (req.url.endsWith("ok.js")) {
        return new h.MockResponse("ok", { status: 200, type: "basic" });
      }
      if (req.url.endsWith("missing.js")) {
        return new h.MockResponse("no", { status: 404, type: "basic" });
      }
      if (req.url.endsWith("error.js")) {
        return new h.MockResponse("err", { status: 500, type: "basic" });
      }
      return new h.MockResponse("opaque", { status: 200, type: "opaque" });
    },
  });

  await h.dispatch("fetch", { request: new h.MockRequest(`${scope}ok.js`) });
  await h.dispatch("fetch", { request: new h.MockRequest(`${scope}missing.js`) });
  await h.dispatch("fetch", { request: new h.MockRequest(`${scope}error.js`) });
  await h.dispatch("fetch", { request: new h.MockRequest(`${scope}opaque.js`) });

  const cacheMap = h.mockCaches.store.get(currentCache);
  assert.equal(cacheMap.has(`${scope}ok.js`), true);
  assert.equal(cacheMap.has(`${scope}missing.js`), false);
  assert.equal(cacheMap.has(`${scope}error.js`), false);
  assert.equal(cacheMap.has(`${scope}opaque.js`), false);
});

Deno.test("sw normalizes trailing-slash-less scope and isolates sibling repo prefixes", async () => {
  const bareScope = "https://user.github.io/Shader-Avatar-Manager";
  const h = createSwHarness({ scope: bareScope });

  await h.dispatch("install");
  for (const req of h.mockCaches.addedRequests) {
    assert.ok(
      req.url.startsWith(`${bareScope}/`),
      `Expected precache URL under ${bareScope}/, got ${req.url}`,
    );
  }

  const inScopeRes = await h.dispatch("fetch", {
    request: new h.MockRequest(`${bareScope}/index.html`, { method: "GET", mode: "navigate" }),
  });
  assert.equal(inScopeRes.handled, true);
  assert.equal(inScopeRes.response.status, 200);

  const siblingRes = await h.dispatch("fetch", {
    request: new h.MockRequest(`${bareScope}-v2/index.html`, { method: "GET", mode: "navigate" }),
  });
  assert.equal(siblingRes.handled, false);
});

Deno.test("sw fetch skips caching redirected responses on asset and navigate requests", async () => {
  const scope = "https://user.github.io/Shader-Avatar-Manager/";
  const versionMatch = SW_SRC.match(/const\s+CACHE_VERSION\s*=\s*["']([^"']+)["']/);
  const currentCache = `shaders-pwa-${versionMatch[1]}`;

  const h = createSwHarness({
    scope,
    fetchImpl: () => new h.MockResponse("redir", { status: 200, type: "basic", redirected: true }),
  });

  await h.dispatch("fetch", {
    request: new h.MockRequest(`${scope}index.html`, { method: "GET", mode: "navigate" }),
  });
  await h.dispatch("fetch", {
    request: new h.MockRequest(`${scope}redirected.js`, { method: "GET", mode: "cors" }),
  });

  const cacheMap = h.mockCaches.store.get(currentCache);
  assert.equal(cacheMap.has(`${scope}index.html`), false);
  assert.equal(cacheMap.has(`${scope}redirected.js`), false);
});

Deno.test("sw install precaches multi-page HTML, shared CSS, and site modules", async () => {
  const scope = "https://example.github.io/Shader-Avatar-Manager/";
  const h = createSwHarness({ scope, hasActiveWorker: false });

  await h.dispatch("install");

  const urls = new Set(h.mockCaches.addedRequests.map((req) => req.url));
  for (
    const rel of [
      "docs.html",
      "privacy.html",
      "styles/site.css",
      "src/avatar-engine.js",
      "src/avatar-settings.js",
      "src/custom-shader-panel.js",
      "src/shaders/custom-shader-validator.js",
      "src/llm/shader-prompt.js",
      "src/llm/shader-llm-client.js",
      "pwa-register.js",
      "site-config.js",
      "site-ui.js",
      "docs-search.js",
    ]
  ) {
    assert.equal(urls.has(`${scope}${rel}`), true, `Expected ${rel} to be precached`);
  }
});

Deno.test("sw fetch ignores cross-origin POST LLM calls and localhost Ollama POST requests", async () => {
  const scope = "https://example.github.io/Shader-Avatar-Manager/";
  const h = createSwHarness({ scope, hasActiveWorker: false });

  const geminiRes = await h.dispatch("fetch", {
    request: new h.MockRequest(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
      { method: "POST", mode: "cors" },
    ),
  });
  assert.equal(geminiRes.handled, false);

  const ollamaRes = await h.dispatch("fetch", {
    request: new h.MockRequest("http://localhost:11434/v1/chat/completions", {
      method: "POST",
      mode: "cors",
    }),
  });
  assert.equal(ollamaRes.handled, false);
});

Deno.test("sw fetch serves cached docs.html and privacy.html offline without overwriting index.html", async () => {
  const scope = "https://example.github.io/Shader-Avatar-Manager/";
  const versionMatch = SW_SRC.match(/const\s+CACHE_VERSION\s*=\s*["']([^"']+)["']/);
  const currentCache = `shaders-pwa-${versionMatch[1]}`;

  const h = createSwHarness({
    scope,
    fetchImpl: () => {
      throw new Error("offline");
    },
  });

  await h.dispatch("install");

  const docsRes = await h.dispatch("fetch", {
    request: new h.MockRequest(`${scope}docs.html?q=blur#camera-privacy`, {
      method: "GET",
      mode: "navigate",
    }),
  });
  assert.equal(docsRes.handled, true);
  assert.equal(docsRes.response.status, 200);
  assert.equal(await docsRes.response.text(), `cached:${scope}docs.html`);

  const privacyRes = await h.dispatch("fetch", {
    request: new h.MockRequest(`${scope}privacy.html`, {
      method: "GET",
      mode: "navigate",
    }),
  });
  assert.equal(privacyRes.handled, true);
  assert.equal(privacyRes.response.status, 200);
  assert.equal(await privacyRes.response.text(), `cached:${scope}privacy.html`);

  const unknownRes = await h.dispatch("fetch", {
    request: new h.MockRequest(`${scope}unknown-route`, {
      method: "GET",
      mode: "navigate",
    }),
  });
  assert.equal(unknownRes.handled, true);
  assert.equal(unknownRes.response.status, 200);
  assert.equal(await unknownRes.response.text(), `cached:${scope}index.html`);

  const cacheMap = h.mockCaches.store.get(currentCache);
  assert.equal(await cacheMap.get(`${scope}index.html`).text(), `cached:${scope}index.html`);
});

Deno.test("sw fetch caches uncached secondary navigation under its normalized pathname and preserves index.html", async () => {
  const scope = "https://example.github.io/Shader-Avatar-Manager/";
  const versionMatch = SW_SRC.match(/const\s+CACHE_VERSION\s*=\s*["']([^"']+)["']/);
  const currentCache = `shaders-pwa-${versionMatch[1]}`;

  const h = createSwHarness({
    scope,
    initialCaches: {
      [currentCache]: {
        [`${scope}index.html`]: new Response("home-page", { status: 200 }),
      },
    },
    fetchImpl: (req) => {
      if (req.url.includes("docs.html")) {
        return new h.MockResponse("fresh-docs", { status: 200, type: "basic" });
      }
      return new h.MockResponse("redir-privacy", { status: 200, type: "basic", redirected: true });
    },
  });

  const docsRes = await h.dispatch("fetch", {
    request: new h.MockRequest(`${scope}docs.html?tab=1#custom-ai`, {
      method: "GET",
      mode: "navigate",
    }),
  });
  assert.equal(docsRes.handled, true);
  assert.equal(await docsRes.response.text(), "fresh-docs");

  await h.dispatch("fetch", {
    request: new h.MockRequest(`${scope}privacy.html`, {
      method: "GET",
      mode: "navigate",
    }),
  });

  const cacheMap = h.mockCaches.store.get(currentCache);
  assert.equal(cacheMap.has(`${scope}docs.html`), true);
  assert.equal(cacheMap.has(`${scope}privacy.html`), false);
  assert.equal(await cacheMap.get(`${scope}index.html`).text(), "home-page");
});
