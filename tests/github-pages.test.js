import assert from "node:assert/strict";

const ROOT_URL = new URL("../", import.meta.url);
const WORKFLOW_URL = new URL(".github/workflows/deploy-pages.yml", ROOT_URL);
const DISABLED_WORKFLOW_URL = new URL(".github/workflows/deploy-pages.yml.disabled", ROOT_URL);
const BUILD_PWA_SH_URL = new URL("build-pwa.sh", ROOT_URL);

function extractSection(yaml, header) {
  const start = yaml.indexOf(header);
  assert.ok(start !== -1, `Missing section "${header}"`);
  return yaml.slice(start);
}

Deno.test("deploy-pages.yml is enabled and deploy-pages.yml.disabled does not exist", async () => {
  const workflowStat = await Deno.stat(WORKFLOW_URL);
  assert.equal(workflowStat.isFile, true);
  await assert.rejects(() => Deno.stat(DISABLED_WORKFLOW_URL), Deno.errors.NotFound);
});

Deno.test("deploy-pages.yml triggers, permissions, and concurrency follow least-privilege Pages rules", async () => {
  const yaml = await Deno.readTextFile(WORKFLOW_URL);

  assert.match(
    yaml,
    /push:\s*\n\s*branches:\s*\[\s*["']?main["']?\s*\]/,
    "Must trigger on push to main",
  );
  assert.equal(
    /^\s*pull_request:/m.test(yaml),
    false,
    "Must not trigger on pull_request (handled by pr-checks.yml)",
  );
  assert.match(yaml, /workflow_dispatch:/, "Must allow manual workflow_dispatch");

  const jobsIdx = yaml.indexOf("\njobs:");
  assert.ok(jobsIdx !== -1, "Missing jobs section");
  const headerBlock = yaml.slice(0, jobsIdx);

  assert.match(
    headerBlock,
    /permissions:\s*\n\s*contents:\s*read/,
    "Top-level permissions must be contents: read",
  );
  assert.equal(
    /pages:\s*write/.test(headerBlock),
    false,
    "Top-level permissions must not grant pages: write",
  );
  assert.equal(
    /id-token:\s*write/.test(headerBlock),
    false,
    "Top-level permissions must not grant id-token: write",
  );

  assert.match(
    headerBlock,
    /cancel-in-progress:\s*\$\{\{\s*github\.event_name\s*==\s*'pull_request'\s*\}\}/,
    "Concurrency must cancel stale PR checks without cancelling non-PR deploys",
  );
});

Deno.test("deploy-pages.yml build job audits, tests PWA suites only, type-checks, and gates artifact upload", async () => {
  const yaml = await Deno.readTextFile(WORKFLOW_URL);
  const buildBlock = extractSection(yaml, "\n  build:").split("\n  deploy:")[0];

  assert.match(buildBlock, /uses:\s*actions\/checkout@v4/);
  assert.match(buildBlock, /uses:\s*denoland\/setup-deno@v2/);
  assert.match(buildBlock, /deno run --allow-read --allow-write scripts\/build-pwa\.js/);
  assert.match(buildBlock, /deno test --allow-read/);

  for (
    const suite of [
      "tests/pwa-package.test.js",
      "tests/pwa-service-worker.test.js",
      "tests/pwa-register.test.js",
      "tests/site-config.test.js",
      "tests/site-ui.test.js",
      "tests/docs-search.test.js",
      "tests/github-pages.test.js",
      "tests/accessibility.test.js",
      "tests/shader-contract.test.js",
      "tests/custom-shader-panel.test.js",
      "tests/avatar-engine.test.js",
      "tests/avatar-settings.test.js",
      "tests/custom-shader-validator.test.js",
      "tests/shader-prompt.test.js",
      "tests/shader-llm-client.test.js",
    ]
  ) {
    assert.ok(buildBlock.includes(suite), `Build job must run ${suite}`);
  }

  for (
    const extSuite of [
      "tests/cws-package.test.js",
      "tests/firefox-extension.test.js",
      "tests/safari-extension.test.js",
    ]
  ) {
    assert.equal(
      buildBlock.includes(extSuite),
      false,
      `Build job must not run unbuilt extension suite ${extSuite}`,
    );
  }

  assert.match(buildBlock, /deno check/);
  for (
    const mod of [
      "src/pwa/pwa-register.js",
      "src/pwa/site-config.js",
      "src/pwa/site-ui.js",
      "src/pwa/docs-search.js",
      "src/avatar-engine.js",
      "src/avatar-settings.js",
      "src/custom-shader-panel.js",
      "src/shaders/custom-shader-validator.js",
      "src/llm/shader-prompt.js",
      "src/llm/shader-llm-client.js",
    ]
  ) {
    assert.ok(buildBlock.includes(mod), `Build job deno check must include ${mod}`);
  }

  const configureIdx = buildBlock.indexOf("actions/configure-pages@v5");
  const uploadIdx = buildBlock.indexOf("actions/upload-pages-artifact@v3");
  assert.ok(configureIdx !== -1, "Missing actions/configure-pages@v5");
  assert.ok(uploadIdx !== -1, "Missing actions/upload-pages-artifact@v3");

  const configureSnippet = buildBlock.slice(Math.max(0, configureIdx - 120), configureIdx + 60);
  const uploadSnippet = buildBlock.slice(Math.max(0, uploadIdx - 120), uploadIdx + 120);
  assert.match(configureSnippet, /if:\s*github\.event_name\s*!=\s*'pull_request'/);
  assert.match(uploadSnippet, /if:\s*github\.event_name\s*!=\s*'pull_request'/);
  assert.match(uploadSnippet, /path:\s*dist\/pwa/);
});

Deno.test("deploy-pages.yml deploy job is gated off PRs with scoped Pages write permissions", async () => {
  const yaml = await Deno.readTextFile(WORKFLOW_URL);
  const deployBlock = extractSection(yaml, "\n  deploy:");

  assert.match(deployBlock, /if:\s*github\.event_name\s*!=\s*'pull_request'/);
  assert.match(deployBlock, /needs:\s*build/);
  assert.match(deployBlock, /pages:\s*write/);
  assert.match(deployBlock, /id-token:\s*write/);
  assert.match(deployBlock, /name:\s*github-pages/);
  assert.match(deployBlock, /uses:\s*actions\/deploy-pages@v4/);
});

Deno.test("build-pwa.sh documents and validates --subpath preview with safe symlink cleanup", async () => {
  const script = await Deno.readTextFile(BUILD_PWA_SH_URL);

  assert.match(script, /src\/pwa\/icons\//, "Must document src/pwa/icons/ output");
  assert.match(script, /dist\/pwa\/sw\.js/, "Must document dist/pwa/sw.js stamping");
  assert.match(
    script,
    /src\/pwa\/manifest\.webmanifest/,
    "Must reference src/pwa/manifest.webmanifest",
  );
  assert.match(script, /src\/pwa\/index\.html/, "Must reference src/pwa/index.html");
  assert.match(script, /--subpath <path>/, "usage() must document --subpath <path>");
  assert.match(script, /--subpath\)/, "Must parse --subpath <path>");
  assert.match(script, /--subpath=\*\)/, "Must parse --subpath=<path>");
  assert.match(script, /--subpath requires --serve/, "Must reject --subpath without --serve");
  assert.match(script, /mktemp -d/, "Must serve subpath from a temporary directory");
  assert.match(script, /ln -s/, "Must symlink dist/pwa into the temporary subpath");
  assert.match(script, /trap\s+['"]rm -rf/, "Must clean up temp directory with trap");
  assert.match(script, /EXIT INT TERM/, "Cleanup trap must handle EXIT INT TERM");
  assert.match(script, /\.\./, "Must reject parent-directory traversal in --subpath");
});
