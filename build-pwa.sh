#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: ./build-pwa.sh [options]

Builds and audits the offline Progressive Web App bundle:
  - Generates PNG icons in src/pwa/icons/ (32, 180, 192, 512, maskable)
  - Stamps a deterministic SHA-256 CACHE_VERSION into dist/pwa/sw.js (leaving src/pwa/sw.js clean)
  - Audits src/pwa/manifest.webmanifest, src/pwa/index.html, and precached module coverage
  - Stages the static deploy bundle in dist/pwa/

Options:
  --serve            Serve dist/pwa/ locally after building (http://localhost:<port>/)
  --port <port>      Port to serve on with --serve (default: $PORT or 8123)
  --subpath <path>   Mount dist/pwa/ at /<path>/ when used with --serve
  -h, --help         Show this help message and exit

Examples:
  ./build-pwa.sh
  ./build-pwa.sh --serve
  ./build-pwa.sh --serve --port 4173
  ./build-pwa.sh --serve --subpath Shader-Avatar-Manager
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
SUBPATH=""
SUBPATH_SET=0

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
    --subpath)
      if [[ $# -lt 2 || -z "$2" ]]; then
        echo "Error: --subpath requires a non-empty relative path." >&2
        exit 1
      fi
      SUBPATH="$2"
      SUBPATH_SET=1
      shift 2
      ;;
    --subpath=*)
      val="${1#--subpath=}"
      if [[ -z "$val" ]]; then
        echo "Error: --subpath requires a non-empty relative path." >&2
        exit 1
      fi
      SUBPATH="$val"
      SUBPATH_SET=1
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

if [[ "$SUBPATH_SET" -eq 1 ]]; then
  if [[ "$SERVE" -ne 1 ]]; then
    echo "Error: --subpath requires --serve." >&2
    exit 1
  fi
  while [[ "$SUBPATH" == /* ]]; do
    SUBPATH="${SUBPATH#/}"
  done
  while [[ "$SUBPATH" == */ ]]; do
    SUBPATH="${SUBPATH%/}"
  done
  if [[ -z "$SUBPATH" ]] || ! [[ "$SUBPATH" =~ ^[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*$ ]]; then
    echo "Error: invalid --subpath '$SUBPATH' (use letters, numbers, '.', '_', '-', and '/' segments)." >&2
    exit 1
  fi
  IFS='/' read -r -a subpath_segments <<< "$SUBPATH"
  for seg in "${subpath_segments[@]}"; do
    if [[ "$seg" == "." || "$seg" == ".." ]]; then
      echo "Error: invalid --subpath '$SUBPATH' ('.' and '..' segments are not allowed)." >&2
      exit 1
    fi
  done
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

require_cmd deno "install from https://deno.com/"

echo "==> Building and auditing offline PWA bundle (src/pwa/icons/, dist/pwa/sw.js, dist/pwa/)..."
deno run --allow-read --allow-write scripts/build-pwa.js

if [[ "$SERVE" -eq 1 ]]; then
  if [[ -n "$SUBPATH" ]]; then
    SERVE_TMP_DIR="$(mktemp -d)"
    trap 'rm -rf "$SERVE_TMP_DIR"' EXIT INT TERM
    mkdir -p "$(dirname "$SERVE_TMP_DIR/$SUBPATH")"
    ln -s "$ROOT_DIR/dist/pwa" "$SERVE_TMP_DIR/$SUBPATH"

    echo "Serving offline PWA bundle from dist/pwa/ at /${SUBPATH}/"
    echo "Open http://localhost:${PORT}/${SUBPATH}/"
    echo "Press Ctrl+C to stop."

    if command -v python3 >/dev/null 2>&1; then
      python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$SERVE_TMP_DIR"
      exit $?
    fi

    if command -v npx >/dev/null 2>&1; then
      npx --yes serve "$SERVE_TMP_DIR" -l "tcp://127.0.0.1:${PORT}"
      exit $?
    fi

    echo "Error: neither python3 nor npx is installed." >&2
    exit 1
  fi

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
