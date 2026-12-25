#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: ./run.sh [options] [port]

Builds and serves the audited offline PWA bundle (dist/pwa/) locally.

Options:
  --pwa        Accepted for backward compatibility (default behavior)
  -h, --help   Show this help message and exit

Arguments:
  port         Port to bind on 127.0.0.1 (default: $PORT or 8123)

Examples:
  ./run.sh
  ./run.sh 4173
  ./run.sh --pwa
  ./run.sh --pwa 4173
EOF
}

ENV_PORT="${PORT:-8123}"
PORT=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    -h|--help)
      usage
      exit 0
      ;;
    --pwa)
      shift
      ;;
    -*)
      echo "Error: unknown option '$1'." >&2
      echo "Run '$0 --help' for usage." >&2
      exit 1
      ;;
    *)
      if [[ -n "$PORT" ]]; then
        echo "Error: unexpected extra argument '$1'." >&2
        echo "Run '$0 --help' for usage." >&2
        exit 1
      fi
      PORT="$1"
      shift
      ;;
  esac
done

PORT="${PORT:-$ENV_PORT}"
if ! [[ "$PORT" =~ ^[0-9]+$ ]] || (( PORT < 1 || PORT > 65535 )); then
  echo "Error: port must be an integer between 1 and 65535 (got '$PORT')." >&2
  exit 1
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

exec "$ROOT_DIR/build-pwa.sh" --serve --port "$PORT"
