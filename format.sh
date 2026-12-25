#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: ./format.sh [options] [--] [deno fmt args...]

Options:
  --check      Verify formatting without modifying files
  -h, --help   Show this help message and exit
  --           Forward all remaining arguments to deno fmt

Examples:
  ./format.sh
  ./format.sh --check
  ./format.sh src/pwa/site-config.js
  ./format.sh --check -- scripts/
EOF
}

DENO_ARGS=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    -h|--help)
      usage
      exit 0
      ;;
    --check)
      DENO_ARGS+=("--check")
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

if [[ ${#DENO_ARGS[@]} -gt 0 ]]; then
  exec deno fmt "${DENO_ARGS[@]}"
else
  exec deno fmt
fi
