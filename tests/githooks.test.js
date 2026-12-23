import assert from "node:assert/strict";

const ROOT_URL = new URL("../", import.meta.url);
const PRE_PUSH_URL = new URL(".githooks/pre-push", ROOT_URL);
const SETUP_HOOKS_URL = new URL("setup-hooks.sh", ROOT_URL);

Deno.test("pre-push hook exists, is executable, and uses bash strict mode", async () => {
  const stat = await Deno.stat(PRE_PUSH_URL);
  assert.equal(stat.isFile, true);
  assert.ok(stat.mode !== null && (stat.mode & 0o111) !== 0, ".githooks/pre-push must be executable");

  const script = await Deno.readTextFile(PRE_PUSH_URL);
  assert.ok(script.startsWith("#!/usr/bin/env bash\n"), "pre-push must use bash shebang");
  assert.match(script, /^set -euo pipefail$/m, "pre-push must enable strict mode");
});

Deno.test("pre-push hook runs build.sh before test.sh --check and preserves non-zero exit codes", async () => {
  const script = await Deno.readTextFile(PRE_PUSH_URL);

  assert.match(
    script,
    /ROOT_DIR="\$\(cd "\$\(dirname "\$\{BASH_SOURCE\[0\]\}"\)\/\.\." && pwd\)"/,
    "pre-push must resolve repo root from .githooks/"
  );
  assert.match(script, /cd "\$ROOT_DIR"/, "pre-push must run from repo root");

  const buildIdx = script.indexOf('"$ROOT_DIR/build.sh" || status=$?');
  const testIdx = script.indexOf('"$ROOT_DIR/test.sh" --check || status=$?');
  assert.ok(buildIdx !== -1, "pre-push must run build.sh capturing its exit status");
  assert.ok(testIdx !== -1, "pre-push must run test.sh --check capturing its exit status");
  assert.ok(buildIdx < testIdx, "pre-push must run build.sh before test.sh --check");

  assert.equal(
    /if ! ["']?\$ROOT_DIR\/(build|test)\.sh/.test(script),
    false,
    "pre-push must not invert $? with 'if !'"
  );
  assert.match(script, /if \[\[ "\$status" -ne 0 \]\]; then/, "pre-push must check captured exit status");
  assert.match(script, /exit "\$status"/, "pre-push must exit with the failing command's status");
});

Deno.test("pre-push hook handles missing scripts, delete-only pushes, and GUI PATH fallback", async () => {
  const script = await Deno.readTextFile(PRE_PUSH_URL);

  assert.match(
    script,
    /if \[\[ ! -x "\$ROOT_DIR\/build\.sh" \]\]; then\s*\n\s*echo "Error:.*>&2\s*\n\s*exit 1/,
    "pre-push must fail clearly when build.sh is missing or not executable"
  );
  assert.match(
    script,
    /if \[\[ ! -x "\$ROOT_DIR\/test\.sh" \]\]; then\s*\n\s*echo "Error:.*>&2\s*\n\s*exit 1/,
    "pre-push must fail clearly when test.sh is missing or not executable"
  );

  assert.match(script, /if \[\[ ! -t 0 \]\]; then/, "pre-push must only read stdin when non-interactive");
  assert.match(script, /\[\[ ! "\$\{local_oid:-\}" =~ \^0\+\$ \]\]/, "pre-push must detect all-zero delete OIDs");
  assert.match(
    script,
    /if \[\[ "\$ref_count" -gt 0 && "\$has_non_delete" -eq 0 \]\]; then/,
    "pre-push must skip only when at least one ref was read and all are deletes"
  );

  assert.match(script, /if ! command -v deno >\/dev\/null 2>&1; then/, "pre-push must check PATH for deno");
  assert.match(script, /\$\{HOME:\+\$HOME\/\.deno\/bin\}/, "pre-push must include ~/.deno/bin fallback");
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
  assert.match(script, /chmod \+x "\$HOOK_PATH"/, "setup-hooks.sh must ensure pre-push is executable");
  assert.match(
    script,
    /git config --local core\.hooksPath \.githooks/,
    "setup-hooks.sh must configure local core.hooksPath to .githooks"
  );
});

Deno.test("setup-hooks.sh validates arguments, repository state, and safe uninstall", async () => {
  const script = await Deno.readTextFile(SETUP_HOOKS_URL);

  assert.match(
    script,
    /Error: cannot combine --status with --uninstall\./,
    "setup-hooks.sh must reject conflicting --status and --uninstall flags"
  );
  assert.match(
    script,
    /Error: cannot combine --uninstall with --status\./,
    "setup-hooks.sh must reject conflicting --uninstall and --status flags"
  );
  assert.match(script, /Error: unknown argument '\$1'\./, "setup-hooks.sh must reject unknown arguments");
  assert.match(script, /if ! command -v git >\/dev\/null 2>&1; then/, "setup-hooks.sh must check for git");
  assert.match(
    script,
    /if ! git rev-parse --git-dir >\/dev\/null 2>&1; then/,
    "setup-hooks.sh must verify it runs inside a Git repository"
  );
  assert.match(
    script,
    /if \[\[ ! -d "\$ROOT_DIR\/\.githooks" \|\| ! -f "\$HOOK_PATH" \]\]; then/,
    "setup-hooks.sh must verify .githooks/pre-push exists before installing"
  );
  assert.match(
    script,
    /if git config --local --get core\.hooksPath >\/dev\/null 2>&1; then\s*\n\s*git config --local --unset core\.hooksPath/,
    "setup-hooks.sh must guard --unset so uninstalling when unset exits 0"
  );
});
