import assert from "node:assert/strict";

const ROOT_URL = new URL("../", import.meta.url);
const RUN_SH_URL = new URL("run.sh", ROOT_URL);

Deno.test("run.sh exists, is executable, and uses bash strict mode", async () => {
  const stat = await Deno.stat(RUN_SH_URL);
  assert.equal(stat.isFile, true);
  assert.ok(stat.mode !== null && (stat.mode & 0o111) !== 0, "run.sh must be executable");

  const script = await Deno.readTextFile(RUN_SH_URL);
  assert.ok(script.startsWith("#!/usr/bin/env bash\n"), "run.sh must use bash shebang");
  assert.match(script, /^set -euo pipefail$/m, "run.sh must enable strict mode");
});

Deno.test("run.sh delegates directly to build-pwa.sh --serve with backward-compatible --pwa flag", async () => {
  const script = await Deno.readTextFile(RUN_SH_URL);

  assert.match(script, /usage\(\)\s*\{/, "run.sh must define usage()");
  assert.match(script, /-h\|--help\)/, "run.sh must support -h and --help");
  assert.match(script, /--pwa\)/, "run.sh must keep accepting --pwa for backward compatibility");
  assert.match(
    script,
    /ROOT_DIR="\$\(cd "\$\(dirname "\$\{BASH_SOURCE\[0\]\}"\)" && pwd\)"/,
    "run.sh must resolve repo root",
  );
  assert.match(script, /cd "\$ROOT_DIR"/, "run.sh must run from repo root");
  assert.match(
    script,
    /^exec "\$ROOT_DIR\/build-pwa\.sh" --serve --port "\$PORT"$/m,
    "run.sh must always delegate to build-pwa.sh --serve",
  );
  assert.equal(
    script.includes("python3 -m http.server"),
    false,
    "run.sh must not serve repo root directly with python3",
  );
  assert.equal(
    script.includes("npx --yes serve"),
    false,
    "run.sh must not serve repo root directly with npx serve",
  );
});

Deno.test("run.sh validates ports and rejects unknown options or extra arguments", async () => {
  const script = await Deno.readTextFile(RUN_SH_URL);

  assert.match(script, /-\*\)\s*\n\s*echo "Error: unknown option '\$1'\." >&2/);
  assert.match(script, /Error: unexpected extra argument '\$1'\./);
  assert.match(
    script,
    /if ! \[\[ "\$PORT" =~ \^\[0-9\]\+\$ \]\] \|\| \(\( PORT < 1 \|\| PORT > 65535 \)\); then/,
    "run.sh must enforce numeric port range 1..65535",
  );
  assert.match(
    script,
    /Error: port must be an integer between 1 and 65535/,
    "run.sh must emit a clear port validation error",
  );
});
