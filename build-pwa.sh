#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: ./build-pwa.sh [options]

Builds and audits the offline Progressive Web App bundle:
  - Generates PNG icons in icons/ (32, 180, 192, 512, maskable)
  - Stamps a deterministic SHA-256 CACHE_VERSION into sw.js
  - Audits manifest.webmanifest, index.html, and precached module coverage
  - Stages the static deploy bundle in dist/pwa/

Options:
  --serve          Serve dist/pwa/ locally after building (http://localhost:<port>/)
  --port <port>    Port to serve on with --serve (default: $PORT or 8123)
  -h, --help       Show this help message and exit

Examples:
  ./build-pwa.sh
  ./build-pwa.sh --serve
  ./build-pwa.sh --serve --port 4173
EOF
}

require_cmd() {
  local cmd="$1"
  local hint="${2:-}"
  if ! command -v "$cmd" >/dev/null 2>&1; then
    if [[ -n "$hint" ]]; then
      echo "Error: '$cmd' is required ($hint)." >&2
    else
      echo "Error: '$cmd' is required but not installed or not on PATH." >&2
    fi
    exit 1
  fi
}

SERVE=0
PORT="${PORT:-8123}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    -h|--help)
      usage
      exit 0
      ;;
    --serve)
      SERVE=1
      shift
      ;;
    --port)
      if [[ $# -lt 2 || -z "$2" ]]; then
        echo "Error: --port requires an integer between 1 and 65535." >&2
        exit 1
      fi
      PORT="$2"
      shift 2
      ;;
    --port=*)
      val="${1#--port=}"
      if [[ -z "$val" ]]; then
        echo "Error: --port requires an integer between 1 and 65535." >&2
        exit 1
      fi
      PORT="$val"
      shift
      ;;
    *)
      echo "Error: unknown argument '$1'." >&2
      echo "Run '$0 --help' for usage." >&2
      exit 1
      ;;
  esac
done

if ! [[ "$PORT" =~ ^[0-9]+$ ]] || (( PORT < 1 || PORT > 65535 )); then
  echo "Error: port must be an integer between 1 and 65535 (got '$PORT')." >&2
  exit 1
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

require_cmd deno "install from https://deno.com/"

echo "==> Building and auditing offline PWA bundle (icons/, sw.js, dist/pwa/)..."
deno run --allow-read --allow-write scripts/build-pwa.js

if [[ "$SERVE" -eq 1 ]]; then
  echo "Serving offline PWA bundle from dist/pwa/"
  echo "Open http://localhost:${PORT}/"
  echo "Press Ctrl+C to stop."

  if command -v python3 >/dev/null 2>&1; then
    exec python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$ROOT_DIR/dist/pwa"
  fi

  if command -v npx >/dev/null 2>&1; then
    exec npx --yes serve "$ROOT_DIR/dist/pwa" -l "tcp://127.0.0.1:${PORT}"
  fi

  echo "Error: neither python3 nor npx is installed." >&2
  exit 1
fi

echo "Done."
