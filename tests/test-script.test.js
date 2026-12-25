import assert from "node:assert/strict";

const ROOT_URL = new URL("../", import.meta.url);
const TEST_SH_URL = new URL("test.sh", ROOT_URL);

Deno.test("test.sh exists, is executable, and uses bash strict mode", async () => {
  const stat = await Deno.stat(TEST_SH_URL);
  assert.equal(stat.isFile, true);
  assert.ok(stat.mode !== null && (stat.mode & 0o111) !== 0, "test.sh must be executable");

  const script = await Deno.readTextFile(TEST_SH_URL);
  assert.ok(script.startsWith("#!/usr/bin/env bash\n"), "test.sh must use bash shebang");
  assert.match(script, /^set -euo pipefail$/m, "test.sh must enable strict mode");
});

Deno.test("test.sh runs deno test --allow-read from repo root and supports --check, --help, and argument forwarding", async () => {
  const script = await Deno.readTextFile(TEST_SH_URL);

  assert.match(script, /usage\(\)\s*\{/, "test.sh must define usage()");
  assert.match(script, /-h\|--help\)/, "test.sh must support -h and --help");
  assert.match(script, /--check\)/, "test.sh must support --check");
  assert.match(script, /--\)/, "test.sh must support -- argument separator");
  assert.match(
    script,
    /ROOT_DIR="\$\(cd "\$\(dirname "\$\{BASH_SOURCE\[0\]\}"\)" && pwd\)"/,
    "test.sh must resolve repo root",
  );
  assert.match(script, /cd "\$ROOT_DIR"/, "test.sh must run from repo root");
  assert.match(
    script,
    /deno check src\/\*\.js src\/pwa\/\*\.js src\/shaders\/\*\.js src\/llm\/\*\.js src\/extension\/\*\.js scripts\/\*\.js/,
    "test.sh --check must type-check src/ and scripts/ modules",
  );
  assert.match(
    script,
    /exec deno test --allow-read "\$\{DENO_ARGS\[@\]\}"/,
    "test.sh must forward args to deno test --allow-read",
  );
  assert.match(
    script,
    /exec deno test --allow-read$/m,
    "test.sh must run deno test --allow-read when no extra args are given",
  );
});

Deno.test("test.sh handles missing deno binary and empty DENO_ARGS safely on macOS Bash 3.2", async () => {
  const script = await Deno.readTextFile(TEST_SH_URL);

  assert.match(
    script,
    /if ! command -v deno >\/dev\/null 2>&1; then/,
    "test.sh must check for deno before running",
  );
  assert.match(
    script,
    /Error: 'deno' is required.*>&2/,
    "test.sh must report missing deno to stderr",
  );
  assert.match(script, /exit 1/, "test.sh must exit non-zero when deno is missing");
  assert.match(
    script,
    /if \[\[ \$\{#DENO_ARGS\[@\]\} -gt 0 \]\]; then/,
    "test.sh must guard empty DENO_ARGS expansion",
  );
});

Deno.test("test.sh stops with a build hint when generated extension files are missing", async () => {
  const script = await Deno.readTextFile(TEST_SH_URL);

  assert.match(
    script,
    /\[\[ ! -f "\$ROOT_DIR\/extension\/page-bridge\.js" \|\|/,
    "test.sh must check for generated extension output",
  );
  assert.match(
    script,
    /! -f "\$ROOT_DIR\/src\/pwa\/icons\/icon-192\.png" \]\]/,
    "test.sh must check for generated PWA icons",
  );
  assert.match(
    script,
    /Error: generated build files are missing\. Run '\.\/build\.sh' first\..*>&2/,
    "test.sh must tell the user to run ./build.sh on stderr",
  );
  assert.ok(
    script.indexOf("generated build files are missing") < script.indexOf("exec deno test"),
    "test.sh must check generated files before running deno test",
  );
});
