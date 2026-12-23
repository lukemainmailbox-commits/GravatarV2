#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: ./build.sh [options] [target ...]

Delegates to ./build-pwa.sh and ./build-extension.sh.

Targets (defaults to 'all' when none specified):
  all           Build the offline PWA and all browser extension targets
  pwa           Build the offline PWA via ./build-pwa.sh
  extensions    Build all browser extension targets via ./build-extension.sh
  extension     Rebuild unpacked Chrome/Edge/Brave/Arc extension/ bundle (alias: chrome)
  cws           Package Chrome Web Store release zip + store assets (dist/cws/)
  firefox       Build Firefox 140+ MV3 bundle + AMO-audited .xpi (dist/firefox/)
  firefox-lint  Lint dist/firefox/web-extension with web-ext via npx
  safari        Build Safari Web Extension bundle (+ Xcode project unless --no-xcode)
  safari-xcode  Alias for safari (generates safari/Shader Avatar/ Xcode project)
  safari-app    Build unsigned macOS Debug Shader Avatar.app via xcodebuild

Options (forwarded to ./build-pwa.sh):
  --serve                Build targets and serve dist/pwa/ locally (http://localhost:<port>/)
  --port <port>          Port to serve on with --serve (default: $PORT or 8123)
  --subpath <path>       Mount dist/pwa/ at /<path>/ when used with --serve

Options (forwarded to ./build-extension.sh):
  --no-xcode             Skip xcrun safari-web-extension-converter during safari/all
  --safari-app           Also build unsigned macOS Debug .app after safari/all
  --derived-data <path>  Override xcodebuild -derivedDataPath
  --lint                 Also run web-ext lint after firefox/all
  -h, --help             Show this help message and exit

Dedicated scripts:
  ./build-pwa.sh [options]
  ./build-extension.sh [options] [target ...]

Examples:
  ./build.sh
  ./build.sh --serve
  ./build.sh --serve --port 4173
  ./build.sh pwa
  ./build.sh extensions --no-xcode
  ./build.sh firefox --lint
EOF
}

RUN_PWA=0
RUN_EXT=0
TARGETS_SET=0
EXT_ALL=0
SERVE=0
PWA_OPTS=()
PWA_PORT=""
PWA_PORT_SET=0
PWA_SUBPATH_SET=0
EXT_OPTS=()
EXT_TARGETS=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    -h|--help)
      usage
      exit 0
      ;;
    --serve)
      SERVE=1
      PWA_OPTS+=("$1")
      shift
      ;;
    --port)
      if [[ $# -lt 2 || -z "$2" ]]; then
        echo "Error: --port requires an integer between 1 and 65535." >&2
        exit 1
      fi
      PWA_PORT="$2"
      PWA_PORT_SET=1
      PWA_OPTS+=("$1" "$2")
      shift 2
      ;;
    --port=*)
      val="${1#--port=}"
      if [[ -z "$val" ]]; then
        echo "Error: --port requires an integer between 1 and 65535." >&2
        exit 1
      fi
      PWA_PORT="$val"
      PWA_PORT_SET=1
      PWA_OPTS+=("$1")
      shift
      ;;
    --subpath)
      if [[ $# -lt 2 || -z "$2" ]]; then
        echo "Error: --subpath requires a non-empty relative path." >&2
        exit 1
      fi
      PWA_SUBPATH_SET=1
      PWA_OPTS+=("$1" "$2")
      shift 2
      ;;
    --subpath=*)
      val="${1#--subpath=}"
      if [[ -z "$val" ]]; then
        echo "Error: --subpath requires a non-empty relative path." >&2
        exit 1
      fi
      PWA_SUBPATH_SET=1
      PWA_OPTS+=("$1")
      shift
      ;;
    --no-xcode|--safari-app|--lint)
      EXT_OPTS+=("$1")
      shift
      ;;
    --derived-data)
      if [[ $# -lt 2 || -z "$2" ]]; then
        echo "Error: --derived-data requires a directory path." >&2
        exit 1
      fi
      EXT_OPTS+=("$1" "$2")
      shift 2
      ;;
    --derived-data=*)
      val="${1#--derived-data=}"
      if [[ -z "$val" ]]; then
        echo "Error: --derived-data requires a directory path." >&2
        exit 1
      fi
      EXT_OPTS+=("$1")
      shift
      ;;
    -*)
      echo "Error: unknown option '$1'." >&2
      echo "Run '$0 --help' for usage." >&2
      exit 1
      ;;
    all)
      TARGETS_SET=1
      RUN_PWA=1
      RUN_EXT=1
      EXT_ALL=1
      shift
      ;;
    pwa)
      TARGETS_SET=1
      RUN_PWA=1
      shift
      ;;
    extensions)
      TARGETS_SET=1
      RUN_EXT=1
      EXT_ALL=1
      shift
      ;;
    extension|chrome|cws|firefox|firefox-lint|safari|safari-xcode|safari-app)
      TARGETS_SET=1
      RUN_EXT=1
      EXT_TARGETS+=("$1")
      shift
      ;;
    *)
      echo "Error: unknown target '$1'." >&2
      echo "Run '$0 --help' for usage." >&2
      exit 1
      ;;
  esac
done

if [[ "$TARGETS_SET" -eq 0 ]]; then
  RUN_PWA=1
  RUN_EXT=1
  EXT_ALL=1
fi

if [[ "$RUN_PWA" -eq 1 && "$RUN_EXT" -eq 0 && ${#EXT_OPTS[@]} -gt 0 ]]; then
  echo "Error: extension options (${EXT_OPTS[*]}) cannot be used with the 'pwa' target alone. Use ./build-extension.sh for extension builds." >&2
  exit 1
fi

if [[ "$RUN_PWA" -eq 0 && "$RUN_EXT" -eq 1 && ${#PWA_OPTS[@]} -gt 0 ]]; then
  echo "Error: PWA options (${PWA_OPTS[*]}) cannot be used with extension-only targets. Include the 'pwa' target or use ./build-pwa.sh." >&2
  exit 1
fi

if [[ "$PWA_SUBPATH_SET" -eq 1 && "$SERVE" -ne 1 ]]; then
  echo "Error: --subpath requires --serve." >&2
  exit 1
fi

if [[ "$PWA_PORT_SET" -eq 1 || "$SERVE" -eq 1 ]]; then
  effective_port="${PWA_PORT:-${PORT:-8123}}"
  if ! [[ "$effective_port" =~ ^[1-9][0-9]*$ ]] || (( effective_port < 1 || effective_port > 65535 )); then
    echo "Error: port must be an integer between 1 and 65535 (got '$effective_port')." >&2
    exit 1
  fi
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

run_pwa() {
  if [[ ${#PWA_OPTS[@]} -gt 0 ]]; then
    "$ROOT_DIR/build-pwa.sh" "${PWA_OPTS[@]}"
  else
    "$ROOT_DIR/build-pwa.sh"
  fi
}

run_extensions() {
  local ext_args=()
  if [[ ${#EXT_OPTS[@]} -gt 0 ]]; then
    ext_args+=("${EXT_OPTS[@]}")
  fi
  if [[ "$EXT_ALL" -eq 1 ]]; then
    ext_args+=("all")
  elif [[ ${#EXT_TARGETS[@]} -gt 0 ]]; then
    ext_args+=("${EXT_TARGETS[@]}")
  fi
  if [[ ${#ext_args[@]} -gt 0 ]]; then
    "$ROOT_DIR/build-extension.sh" "${ext_args[@]}"
  else
    "$ROOT_DIR/build-extension.sh"
  fi
}

# When serving, finish extension builds first so build-pwa.sh --serve blocks last.
if [[ "$SERVE" -eq 1 ]]; then
  if [[ "$RUN_EXT" -eq 1 ]]; then
    run_extensions
  fi
  if [[ "$RUN_PWA" -eq 1 ]]; then
    exec "$ROOT_DIR/build-pwa.sh" "${PWA_OPTS[@]}"
  fi
else
  if [[ "$RUN_PWA" -eq 1 ]]; then
    run_pwa
  fi
  if [[ "$RUN_EXT" -eq 1 ]]; then
    run_extensions
  fi
fi
