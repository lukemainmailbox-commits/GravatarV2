#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: ./test.sh [options] [--] [deno test args...]

Options:
  --check      Run deno check type-checking before running tests
  -h, --help   Show this help message and exit
  --           Forward all remaining arguments to deno test

Examples:
  ./test.sh
  ./test.sh --check
  ./test.sh tests/pwa-package.test.js
  ./test.sh --filter "auditPwa"
EOF
}

RUN_CHECK=0
DENO_ARGS=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    -h|--help)
      usage
      exit 0
      ;;
    --check)
      RUN_CHECK=1
      shift
      ;;
    --)
      shift
      DENO_ARGS+=("$@")
      break
      ;;
    *)
      DENO_ARGS+=("$1")
      shift
      ;;
  esac
done

if ! command -v deno >/dev/null 2>&1; then
  echo "Error: 'deno' is required (install from https://deno.com/)." >&2
  exit 1
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

if [[ ! -f "$ROOT_DIR/extension/page-bridge.js" || ! -f "$ROOT_DIR/src/pwa/icons/icon-192.png" ]]; then
  echo "Error: generated build files are missing. Run './build.sh' first." >&2
  exit 1
fi

if [[ "$RUN_CHECK" -eq 1 ]]; then
  deno check src/*.js src/pwa/*.js src/shaders/*.js src/llm/*.js src/extension/*.js scripts/*.js
fi

if [[ ${#DENO_ARGS[@]} -gt 0 ]]; then
  exec deno test --allow-read "${DENO_ARGS[@]}"
else
  exec deno test --allow-read
fi
