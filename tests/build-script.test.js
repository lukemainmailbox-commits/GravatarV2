import assert from "node:assert/strict";

const ROOT_URL = new URL("../", import.meta.url);
const BUILD_SH_URL = new URL("build.sh", ROOT_URL);

Deno.test("build.sh exists, is executable, and uses bash strict mode", async () => {
  const stat = await Deno.stat(BUILD_SH_URL);
  assert.equal(stat.isFile, true);
  assert.ok(stat.mode !== null && (stat.mode & 0o111) !== 0, "build.sh must be executable");

  const script = await Deno.readTextFile(BUILD_SH_URL);
  assert.ok(script.startsWith("#!/usr/bin/env bash\n"), "build.sh must use bash shebang");
  assert.match(script, /^set -euo pipefail$/m, "build.sh must enable strict mode");
});

Deno.test("build.sh documents --serve, --port, --subpath, and forwarding examples", async () => {
  const script = await Deno.readTextFile(BUILD_SH_URL);

  assert.match(script, /Options \(forwarded to \.\/build-pwa\.sh\):/);
  assert.match(script, /--serve\s+Build targets and serve dist\/pwa\/ locally/);
  assert.match(script, /--port <port>\s+Port to serve on with --serve/);
  assert.match(script, /--subpath <path>\s+Mount dist\/pwa\/ at \/<path>\/ when used with --serve/);
  assert.match(script, /\.\/build-pwa\.sh \[options\]/);
  assert.match(script, /\.\/build\.sh --serve$/m);
  assert.match(script, /\.\/build\.sh --serve --port 4173$/m);
});

Deno.test("build.sh parses and forwards PWA options and builds extensions before serving", async () => {
  const script = await Deno.readTextFile(BUILD_SH_URL);

  assert.match(script, /--serve\)/);
  assert.match(script, /--port\)/);
  assert.match(script, /--port=\*\)/);
  assert.match(script, /--subpath\)/);
  assert.match(script, /--subpath=\*\)/);

  const serveBlockStart = script.indexOf('if [[ "$SERVE" -eq 1 ]]; then');
  assert.ok(serveBlockStart !== -1, "Must branch on SERVE=1");
  const serveBlock = script.slice(serveBlockStart);
  const elseIdx = serveBlock.indexOf("\nelse\n");
  assert.ok(elseIdx !== -1, "SERVE=1 branch must have an else branch");

  const servingPath = serveBlock.slice(0, elseIdx);
  const extIdx = servingPath.indexOf("run_extensions");
  const pwaIdx = servingPath.indexOf('exec "$ROOT_DIR/build-pwa.sh" "${PWA_OPTS[@]}"');
  assert.ok(extIdx !== -1, "Serving path must run extension builds");
  assert.ok(pwaIdx !== -1, "Serving path must exec build-pwa.sh with PWA_OPTS");
  assert.ok(extIdx < pwaIdx, "Extensions must finish building before build-pwa.sh --serve runs");
});

Deno.test("build.sh guards empty array expansions safely for macOS Bash 3.2", async () => {
  const script = await Deno.readTextFile(BUILD_SH_URL);

  assert.match(script, /if \[\[ \$\{#PWA_OPTS\[@\]\} -gt 0 \]\]; then/);
  assert.match(script, /if \[\[ \$\{#EXT_OPTS\[@\]\} -gt 0 \]\]; then/);
  assert.match(script, /elif \[\[ \$\{#EXT_TARGETS\[@\]\} -gt 0 \]\]; then/);
  assert.match(script, /if \[\[ \$\{#ext_args\[@\]\} -gt 0 \]\]; then/);
});

Deno.test("build.sh validates incompatible target/option combinations and bad PWA option values", async () => {
  const script = await Deno.readTextFile(BUILD_SH_URL);

  assert.match(
    script,
    /if \[\[ "\$RUN_PWA" -eq 1 && "\$RUN_EXT" -eq 0 && \$\{#EXT_OPTS\[@\]\} -gt 0 \]\]; then/,
    "Must reject extension options with pwa-only target",
  );
  assert.match(
    script,
    /if \[\[ "\$RUN_PWA" -eq 0 && "\$RUN_EXT" -eq 1 && \$\{#PWA_OPTS\[@\]\} -gt 0 \]\]; then/,
    "Must reject PWA options with extension-only targets",
  );
  assert.match(script, /Error: --port requires an integer between 1 and 65535\./);
  assert.match(script, /Error: --subpath requires a non-empty relative path\./);
  assert.match(
    script,
    /if \[\[ "\$PWA_SUBPATH_SET" -eq 1 && "\$SERVE" -ne 1 \]\]; then/,
    "Must reject --subpath without --serve",
  );
  assert.match(script, /Error: --subpath requires --serve\./);
  assert.match(
    script,
    /effective_port="\$\{PWA_PORT:-\$\{PORT:-8123\}\}"/,
    "Must validate explicit --port or inherited PORT env var",
  );
  assert.match(
    script,
    /\^\[1-9\]\[0-9\]\*\$/,
    "Port regex must reject 0, non-numeric, and leading-zero values",
  );
  assert.match(
    script,
    /\(\( effective_port < 1 \|\| effective_port > 65535 \)\)/,
    "Must reject out-of-range port numbers",
  );
});
