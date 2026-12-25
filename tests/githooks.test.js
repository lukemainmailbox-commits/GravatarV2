import assert from "node:assert/strict";

const ROOT_URL = new URL("../", import.meta.url);
const PRE_PUSH_URL = new URL(".githooks/pre-push", ROOT_URL);
const SETUP_HOOKS_URL = new URL("setup-hooks.sh", ROOT_URL);
const PR_CHECKS_URL = new URL(".github/workflows/pr-checks.yml", ROOT_URL);
const PR_TEMPLATE_URL = new URL(".github/PULL_REQUEST_TEMPLATE.md", ROOT_URL);
const TYPECHECK_CMD =
  "deno check src/*.js src/pwa/*.js src/shaders/*.js src/llm/*.js src/extension/*.js scripts/*.js";

Deno.test("pre-push hook exists, is executable, and uses bash strict mode", async () => {
  const stat = await Deno.stat(PRE_PUSH_URL);
  assert.equal(stat.isFile, true);
  assert.ok(
    stat.mode !== null && (stat.mode & 0o111) !== 0,
    ".githooks/pre-push must be executable",
  );

  const script = await Deno.readTextFile(PRE_PUSH_URL);
  assert.ok(script.startsWith("#!/usr/bin/env bash\n"), "pre-push must use bash shebang");
  assert.match(script, /^set -euo pipefail$/m, "pre-push must enable strict mode");
});

Deno.test("pre-push hook runs format, lint, build, type-check, and test checks in order and preserves non-zero exit codes", async () => {
  const script = await Deno.readTextFile(PRE_PUSH_URL);

  assert.match(
    script,
    /ROOT_DIR="\$\(cd "\$\(dirname "\$\{BASH_SOURCE\[0\]\}"\)\/\.\." && pwd\)"/,
    "pre-push must resolve repo root from .githooks/",
  );
  assert.match(script, /cd "\$ROOT_DIR"/, "pre-push must run from repo root");

  const fmtIdx = script.indexOf("deno fmt --check || status=$?");
  const lintIdx = script.indexOf("deno lint || status=$?");
  const buildIdx = script.indexOf('"$ROOT_DIR/build.sh" || status=$?');
  const checkIdx = script.indexOf(`${TYPECHECK_CMD} || status=$?`);
  const testIdx = script.indexOf('"$ROOT_DIR/test.sh" || status=$?');
  assert.ok(fmtIdx !== -1, "pre-push must run deno fmt --check capturing its exit status");
  assert.ok(lintIdx !== -1, "pre-push must run deno lint capturing its exit status");
  assert.ok(buildIdx !== -1, "pre-push must run build.sh capturing its exit status");
  assert.ok(checkIdx !== -1, "pre-push must run deno check capturing its exit status");
  assert.ok(testIdx !== -1, "pre-push must run test.sh capturing its exit status");
  assert.equal(
    script.includes('"$ROOT_DIR/test.sh" --check'),
    false,
    "pre-push must not pass --check to test.sh when deno check runs as its own step",
  );
  assert.ok(fmtIdx < lintIdx, "pre-push must run deno fmt --check before deno lint");
  assert.ok(lintIdx < buildIdx, "pre-push must run deno lint before build.sh");
  assert.ok(buildIdx < checkIdx, "pre-push must run build.sh before deno check");
  assert.ok(checkIdx < testIdx, "pre-push must run deno check before test.sh");

  assert.equal(
    /if ! ["']?(?:\$ROOT_DIR\/(?:build|test)\.sh|deno (?:fmt|lint|check))/.test(script),
    false,
    "pre-push must not invert $? with 'if !'",
  );
  assert.match(
    script,
    /if \[\[ "\$status" -ne 0 \]\]; then/,
    "pre-push must check captured exit status",
  );
  assert.match(script, /exit "\$status"/, "pre-push must exit with the failing command's status");
  assert.match(
    script,
    /Run 'deno fmt' to fix formatting/,
    "pre-push format failure message must tell developers to run 'deno fmt'",
  );
  assert.ok(
    script.includes("Error: pre-push type-check failed (exit $status). Push aborted."),
    "pre-push must emit a distinct type-check failure message",
  );
  assert.ok(
    script.includes("Error: pre-push tests failed (exit $status). Push aborted."),
    "pre-push must emit a distinct test failure message",
  );
});

Deno.test("pre-push hook matches PR checks workflow and PR template commands", async () => {
  const [prePush, prChecks, prTemplate] = await Promise.all([
    Deno.readTextFile(PRE_PUSH_URL),
    Deno.readTextFile(PR_CHECKS_URL),
    Deno.readTextFile(PR_TEMPLATE_URL),
  ]);

  for (const command of ["deno fmt --check", "deno lint", "build.sh", TYPECHECK_CMD]) {
    assert.ok(prePush.includes(command), `.githooks/pre-push missing "${command}"`);
    assert.ok(prChecks.includes(command), `pr-checks.yml missing "${command}"`);
    assert.ok(prTemplate.includes(command), `PULL_REQUEST_TEMPLATE.md missing "${command}"`);
  }
});

Deno.test("pre-push hook handles missing deno/scripts, delete-only pushes, and GUI PATH fallback", async () => {
  const script = await Deno.readTextFile(PRE_PUSH_URL);

  const pathFallbackIdx = script.indexOf("export PATH");
  const denoCheckIdx = script.indexOf("if ! command -v deno >/dev/null 2>&1; then\n  echo");
  assert.ok(pathFallbackIdx !== -1, "pre-push must export PATH fallback");
  assert.ok(
    denoCheckIdx !== -1 && denoCheckIdx > pathFallbackIdx,
    "pre-push must fail clearly when deno is still missing after PATH fallback",
  );
  assert.match(
    script,
    /Error: 'deno' is required.*>&2\s*\n\s*exit 1/,
    "pre-push must print an error to stderr and exit 1 when deno is missing",
  );

  assert.match(
    script,
    /if \[\[ ! -x "\$ROOT_DIR\/build\.sh" \]\]; then\s*\n\s*echo "Error:.*>&2\s*\n\s*exit 1/,
    "pre-push must fail clearly when build.sh is missing or not executable",
  );
  assert.match(
    script,
    /if \[\[ ! -x "\$ROOT_DIR\/test\.sh" \]\]; then\s*\n\s*echo "Error:.*>&2\s*\n\s*exit 1/,
    "pre-push must fail clearly when test.sh is missing or not executable",
  );

  assert.match(
    script,
    /if \[\[ ! -t 0 \]\]; then/,
    "pre-push must only read stdin when non-interactive",
  );
  assert.match(
    script,
    /\[\[ ! "\$\{local_oid:-\}" =~ \^0\+\$ \]\]/,
    "pre-push must detect all-zero delete OIDs",
  );
  assert.match(
    script,
    /if \[\[ "\$ref_count" -gt 0 && "\$has_non_delete" -eq 0 \]\]; then/,
    "pre-push must skip only when at least one ref was read and all are deletes",
  );

  assert.match(
    script,
    /if ! command -v deno >\/dev\/null 2>&1; then/,
    "pre-push must check PATH for deno",
  );
  assert.match(
    script,
    /\$\{HOME:\+\$HOME\/\.deno\/bin\}/,
    "pre-push must include ~/.deno/bin fallback",
  );
  assert.match(script, /\/opt\/homebrew\/bin/, "pre-push must include /opt/homebrew/bin fallback");
  assert.match(script, /\/usr\/local\/bin/, "pre-push must include /usr/local/bin fallback");
});

Deno.test("setup-hooks.sh exists, is executable, uses strict mode, and configures core.hooksPath", async () => {
  const stat = await Deno.stat(SETUP_HOOKS_URL);
  assert.equal(stat.isFile, true);
  assert.ok(stat.mode !== null && (stat.mode & 0o111) !== 0, "setup-hooks.sh must be executable");

  const script = await Deno.readTextFile(SETUP_HOOKS_URL);
  assert.ok(script.startsWith("#!/usr/bin/env bash\n"), "setup-hooks.sh must use bash shebang");
  assert.match(script, /^set -euo pipefail$/m, "setup-hooks.sh must enable strict mode");
  assert.match(script, /usage\(\)\s*\{/, "setup-hooks.sh must define usage()");
  assert.match(script, /-h\|--help\)/, "setup-hooks.sh must support -h and --help");
  assert.match(script, /--status\)/, "setup-hooks.sh must support --status");
  assert.match(script, /--uninstall\)/, "setup-hooks.sh must support --uninstall");
  assert.match(
    script,
    /chmod \+x "\$HOOK_PATH"/,
    "setup-hooks.sh must ensure pre-push is executable",
  );
  assert.match(
    script,
    /git config --local core\.hooksPath \.githooks/,
    "setup-hooks.sh must configure local core.hooksPath to .githooks",
  );
});

Deno.test("setup-hooks.sh validates arguments, repository state, and safe uninstall", async () => {
  const script = await Deno.readTextFile(SETUP_HOOKS_URL);

  assert.match(
    script,
    /Error: cannot combine --status with --uninstall\./,
    "setup-hooks.sh must reject conflicting --status and --uninstall flags",
  );
  assert.match(
    script,
    /Error: cannot combine --uninstall with --status\./,
    "setup-hooks.sh must reject conflicting --uninstall and --status flags",
  );
  assert.match(
    script,
    /Error: unknown argument '\$1'\./,
    "setup-hooks.sh must reject unknown arguments",
  );
  assert.match(
    script,
    /if ! command -v git >\/dev\/null 2>&1; then/,
    "setup-hooks.sh must check for git",
  );
  assert.match(
    script,
    /if ! git rev-parse --git-dir >\/dev\/null 2>&1; then/,
    "setup-hooks.sh must verify it runs inside a Git repository",
  );
  assert.match(
    script,
    /if \[\[ ! -d "\$ROOT_DIR\/\.githooks" \|\| ! -f "\$HOOK_PATH" \]\]; then/,
    "setup-hooks.sh must verify .githooks/pre-push exists before installing",
  );
  assert.match(
    script,
    /if git config --local --get core\.hooksPath >\/dev\/null 2>&1; then\s*\n\s*git config --local --unset core\.hooksPath/,
    "setup-hooks.sh must guard --unset so uninstalling when unset exits 0",
  );
});
