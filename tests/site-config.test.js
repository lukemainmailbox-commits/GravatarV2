import assert from "node:assert/strict";
import {
  AVATAR_MODES,
  detectBrowserTarget,
  resolveStoreAction,
  SITE_VERSION,
  STORE_LISTINGS,
  SUPPORT_URL,
  SUPPORTED_PLATFORMS,
} from "../src/pwa/site-config.js";

Deno.test("site config exposes version, support URL, all 4 marketplaces, platforms, and avatar modes", () => {
  assert.equal(SITE_VERSION, "1.0.0");
  assert.equal(
    SUPPORT_URL,
    "https://github.com/lukemainmailbox-commits/Shader-Avatar-Manager/issues",
  );

  assert.deepEqual(
    STORE_LISTINGS.map((entry) => entry.id),
    ["chrome", "firefox", "safari", "edge"],
  );
  for (const entry of STORE_LISTINGS) {
    assert.equal(typeof entry.name, "string");
    assert.ok(entry.name.length > 0);
    assert.equal(typeof entry.browsers, "string");
    assert.ok(entry.browsers.length > 0);
    assert.ok(entry.status === "coming-soon" || entry.status === "live");
    assert.equal(entry.price, "Free");
    assert.equal(typeof entry.url, "string");
    assert.equal(typeof entry.minVersion, "string");
    assert.equal(typeof entry.installHint, "string");
    assert.equal(
      /unpacked|about:debugging|xcode|install-local/i.test(entry.installHint),
      false,
      `STORE_LISTINGS.${entry.id}.installHint must not reference local sideloading`,
    );
  }

  for (
    const platform of [
      "Google Meet",
      "Zoom Web",
      "Microsoft Teams Web",
      "Discord Web",
      "Slack Huddles",
      "Jitsi Meet",
      "Gather",
    ]
  ) {
    assert.ok(
      SUPPORTED_PLATFORMS.some((p) => p.name === platform),
      `Expected platform "${platform}" in SUPPORTED_PLATFORMS`,
    );
  }

  assert.deepEqual(
    AVATAR_MODES.map((m) => m.id),
    ["voice", "singularity", "horizon", "custom"],
  );
  assert.deepEqual(
    AVATAR_MODES.map((m) => m.name),
    ["Voice Orb", "Singularity", "Sonic Horizon", "Custom AI"],
  );
});

Deno.test("detectBrowserTarget accurately detects Edge, Firefox, Safari, and Chromium browsers", () => {
  assert.equal(
    detectBrowserTarget({
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
    }),
    "edge",
  );
  assert.equal(
    detectBrowserTarget({
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) EdgA/131.0.0.0 Safari/537.36",
    }),
    "edge",
  );
  assert.equal(
    detectBrowserTarget({
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 14.5; rv:140.0) Gecko/20100101 Firefox/140.0",
    }),
    "firefox",
  );
  assert.equal(
    detectBrowserTarget({
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
    }),
    "safari",
  );
  assert.equal(
    detectBrowserTarget({
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    }),
    "chrome",
  );
  assert.equal(
    detectBrowserTarget({
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/116.0.0.0",
    }),
    "chrome",
  );
  assert.equal(
    detectBrowserTarget({
      userAgent:
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Vivaldi/7.0",
    }),
    "chrome",
  );
});

Deno.test("detectBrowserTarget returns unknown for missing or unrecognized navigator values", () => {
  assert.equal(detectBrowserTarget(null), "unknown");
  assert.equal(detectBrowserTarget(undefined), "unknown");
  assert.equal(detectBrowserTarget({}), "unknown");
  assert.equal(detectBrowserTarget({ userAgent: "" }), "unknown");
  assert.equal(detectBrowserTarget({ userAgent: "CustomBot/1.0" }), "unknown");
});

Deno.test("resolveStoreAction returns live HTTPS action or safe local-install fallback", () => {
  const live = resolveStoreAction({
    id: "chrome",
    name: "Chrome Web Store",
    status: "live",
    url: "https://chromewebstore.google.com/detail/shader-avatar/example",
  });
  assert.deepEqual(live, {
    href: "https://chromewebstore.google.com/detail/shader-avatar/example",
    external: true,
    badge: null,
    label: "Install on Chrome Web Store",
  });

  const comingSoon = resolveStoreAction({
    id: "firefox",
    name: "Firefox Add-ons (AMO)",
    status: "coming-soon",
    url: "https://addons.mozilla.org/en-US/firefox/addon/shader-avatar/",
  });
  assert.deepEqual(comingSoon, {
    href: "./docs.html#browsers",
    external: false,
    badge: "Coming Soon",
    label: "Browser setup guide",
  });

  for (const unsafeUrl of ["http://example.com/ext", "javascript:alert(1)", "", "not-a-url"]) {
    const fallback = resolveStoreAction({
      id: "edge",
      name: "Microsoft Edge Add-ons",
      status: "live",
      url: unsafeUrl,
    });
    assert.equal(fallback.href, "./docs.html#browsers");
    assert.equal(fallback.external, false);
    assert.equal(fallback.badge, "Coming Soon");
  }

  assert.equal(resolveStoreAction(null).href, "./docs.html#browsers");
  assert.equal(resolveStoreAction(undefined).badge, "Coming Soon");
});
