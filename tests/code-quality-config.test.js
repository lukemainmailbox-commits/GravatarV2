import assert from "node:assert/strict";

const ROOT_URL = new URL("../", import.meta.url);
const DENO_JSON_URL = new URL("deno.json", ROOT_URL);

const GENERATED_EXCLUDES = [
  "dist/",
  "safari/",
  "store/assets/",
  "extension/lib/",
  "extension/page-bridge.js",
  ".agents/",
];

const NON_JS_FMT_EXCLUDES = [
  "**/*.html",
  "**/*.css",
  "**/*.md",
];

const REQUIRED_LINT_RULES = [
  "no-unused-vars",
  "prefer-const",
  "no-this-alias",
  "no-undef",
];

const SOURCE_PATHS = [
  "src/",
  "scripts/",
  "tests/",
  "src/pwa/sw.js",
];

Deno.test("deno.json exists and configures recommended lint rules and JS/JSON/YAML formatting", async () => {
  const stat = await Deno.stat(DENO_JSON_URL);
  assert.equal(stat.isFile, true);

  const config = JSON.parse(await Deno.readTextFile(DENO_JSON_URL));

  assert.ok(Array.isArray(config.lint?.rules?.tags), "lint.rules.tags must be an array");
  assert.ok(
    config.lint.rules.tags.includes("recommended"),
    "lint.rules.tags must include 'recommended'",
  );
  assert.ok(Array.isArray(config.lint?.rules?.exclude), "lint.rules.exclude must be an array");
  assert.ok(
    config.lint.rules.exclude.includes("no-window"),
    "lint.rules.exclude must exclude 'no-window' for browser extension code",
  );
  assert.ok(
    config.lint.rules.exclude.includes("require-await"),
    "lint.rules.exclude must exclude 'require-await'",
  );

  assert.equal(config.fmt?.lineWidth, 100);
  assert.equal(config.fmt?.indentWidth, 2);
  assert.equal(config.fmt?.useTabs, false);
  assert.equal(config.fmt?.singleQuote, false);
  assert.equal(config.fmt?.semiColons, true);

  for (const path of GENERATED_EXCLUDES) {
    assert.ok(
      config.lint?.exclude?.includes(path),
      `lint.exclude must include generated path "${path}"`,
    );
    assert.ok(
      config.fmt?.exclude?.includes(path),
      `fmt.exclude must include generated path "${path}"`,
    );
  }

  for (const pattern of NON_JS_FMT_EXCLUDES) {
    assert.ok(
      config.fmt?.exclude?.includes(pattern),
      `fmt.exclude must include "${pattern}"`,
    );
  }
});

Deno.test("deno.json keeps core bug-catching lint rules enabled and does not exclude source paths", async () => {
  const config = JSON.parse(await Deno.readTextFile(DENO_JSON_URL));
  const excludedRules = config.lint?.rules?.exclude ?? [];
  const lintExcludes = config.lint?.exclude ?? [];
  const fmtExcludes = config.fmt?.exclude ?? [];

  for (const rule of REQUIRED_LINT_RULES) {
    assert.equal(
      excludedRules.includes(rule),
      false,
      `lint.rules.exclude must not disable "${rule}"`,
    );
  }

  for (const sourcePath of SOURCE_PATHS) {
    assert.equal(
      lintExcludes.includes(sourcePath),
      false,
      `lint.exclude must not exclude source path "${sourcePath}"`,
    );
    assert.equal(
      fmtExcludes.includes(sourcePath),
      false,
      `fmt.exclude must not exclude source path "${sourcePath}"`,
    );
  }
});

const GITIGNORED_GENERATED_PATHS = [
  "extension/lib/",
  "extension/page-bridge.js",
  "extension/icons/",
  "src/pwa/icons/",
];

const HAND_AUTHORED_PATHS = [
  "src/pwa/sw.js",
  "src/pwa/privacy.html",
  "src/pwa/manifest.webmanifest",
  "extension/manifest.json",
  "extension/popup.js",
];

Deno.test(".gitignore ignores generated build outputs but keeps hand-authored files tracked", async () => {
  const lines = (await Deno.readTextFile(new URL(".gitignore", ROOT_URL)))
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));

  for (const path of GITIGNORED_GENERATED_PATHS) {
    assert.ok(lines.includes(path), `.gitignore must list generated path "${path}"`);
  }

  assert.equal(lines.includes("icons/"), false, '.gitignore must not retain stale root "icons/"');

  for (const path of HAND_AUTHORED_PATHS) {
    const covered = lines.some((line) =>
      line === path || (line.endsWith("/") && path.startsWith(line))
    );
    assert.equal(covered, false, `.gitignore must not ignore hand-authored file "${path}"`);
  }
});
