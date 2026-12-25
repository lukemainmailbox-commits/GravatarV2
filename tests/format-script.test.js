import assert from "node:assert/strict";

const ROOT_URL = new URL("../", import.meta.url);
const FORMAT_SH_URL = new URL("format.sh", ROOT_URL);

Deno.test("format.sh exists, is executable, and uses bash strict mode", async () => {
  const stat = await Deno.stat(FORMAT_SH_URL);
  assert.equal(stat.isFile, true);
  assert.ok(stat.mode !== null && (stat.mode & 0o111) !== 0, "format.sh must be executable");

  const script = await Deno.readTextFile(FORMAT_SH_URL);
  assert.ok(script.startsWith("#!/usr/bin/env bash\n"), "format.sh must use bash shebang");
  assert.match(script, /^set -euo pipefail$/m, "format.sh must enable strict mode");
});

Deno.test("format.sh runs deno fmt from repo root and supports --check, --help, and argument forwarding", async () => {
  const script = await Deno.readTextFile(FORMAT_SH_URL);

  assert.match(script, /usage\(\)\s*\{/, "format.sh must define usage()");
  assert.match(script, /-h\|--help\)/, "format.sh must support -h and --help");
  assert.match(script, /--check\)/, "format.sh must support --check");
  assert.match(script, /--\)/, "format.sh must support -- argument separator");
  assert.match(
    script,
    /ROOT_DIR="\$\(cd "\$\(dirname "\$\{BASH_SOURCE\[0\]\}"\)" && pwd\)"/,
    "format.sh must resolve repo root",
  );
  assert.match(script, /cd "\$ROOT_DIR"/, "format.sh must run from repo root");
  assert.match(
    script,
    /exec deno fmt "\$\{DENO_ARGS\[@\]\}"/,
    "format.sh must forward args to deno fmt",
  );
  assert.match(
    script,
    /exec deno fmt$/m,
    "format.sh must run plain deno fmt when no args are given",
  );
});

Deno.test("format.sh handles missing deno binary and empty DENO_ARGS safely on macOS Bash 3.2", async () => {
  const script = await Deno.readTextFile(FORMAT_SH_URL);

  assert.match(
    script,
    /if ! command -v deno >\/dev\/null 2>&1; then/,
    "format.sh must check for deno before running",
  );
  assert.match(
    script,
    /Error: 'deno' is required.*>&2/,
    "format.sh must report missing deno to stderr",
  );
  assert.match(script, /exit 1/, "format.sh must exit non-zero when deno is missing");
  assert.match(
    script,
    /if \[\[ \$\{#DENO_ARGS\[@\]\} -gt 0 \]\]; then/,
    "format.sh must guard empty DENO_ARGS expansion",
  );
});

Deno.test("format.sh does not require a prior build", async () => {
  const script = await Deno.readTextFile(FORMAT_SH_URL);

  assert.ok(
    !script.includes("build.sh"),
    "format.sh must not depend on generated build output",
  );
});
