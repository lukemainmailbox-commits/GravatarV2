#!/usr/bin/env bash
set -euo pipefail

if [[ $# -gt 1 ]]; then
  echo "Usage: $0 [port]" >&2
  exit 1
fi

PORT="${1:-${PORT:-8123}}"
if ! [[ "$PORT" =~ ^[0-9]+$ ]] || (( PORT < 1 || PORT > 65535 )); then
  echo "Error: port must be an integer between 1 and 65535 (got '$PORT')." >&2
  exit 1
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

echo "Serving shaders from $ROOT_DIR"
echo "Open http://localhost:${PORT}/ or http://127.0.0.1:${PORT}/"
echo "Press Ctrl+C to stop."

if command -v python3 >/dev/null 2>&1; then
  exec python3 -m http.server "$PORT" --bind 127.0.0.1
fi

if command -v npx >/dev/null 2>&1; then
  exec npx --yes serve -l "tcp://127.0.0.1:${PORT}"
fi

echo "Error: neither python3 nor npx is installed." >&2
exit 1
