#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: ./build-extension.sh [options] [target ...]

Targets (defaults to 'all' when none specified):
  all           Build cws, firefox, and safari (rebuilds extension/ automatically)
  extension     Rebuild unpacked Chrome/Edge/Brave/Arc extension/ bundle (alias: chrome)
  cws           Package Chrome Web Store release zip + store assets (dist/cws/)
  firefox       Build Firefox 140+ MV3 bundle + AMO-audited .xpi (dist/firefox/)
  firefox-lint  Lint dist/firefox/web-extension with web-ext via npx
  safari        Build Safari Web Extension bundle (+ Xcode project unless --no-xcode)
  safari-xcode  Alias for safari (generates safari/Shader Avatar/ Xcode project)
  safari-app    Build unsigned macOS Debug Shader Avatar.app via xcodebuild

Options:
  --no-xcode             Skip xcrun safari-web-extension-converter during safari/all
  --safari-app           Also build unsigned macOS Debug .app after safari/all
  --derived-data <path>  Override xcodebuild -derivedDataPath
                         (default: $DERIVED_DATA_PATH or /tmp/shader-avatar-xcode-derived)
  --lint                 Also run web-ext lint after firefox/all
  -h, --help             Show this help message and exit

Environment:
  SAFARI_BUNDLE_ID       Optional bundle identifier for safari / safari-xcode
                         (default: com.shaderavatar.extension)

Examples:
  ./build-extension.sh
  ./build-extension.sh --no-xcode
  ./build-extension.sh extension
  ./build-extension.sh firefox --lint
  ./build-extension.sh safari --safari-app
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

DO_EXTENSION=0
DO_CWS=0
DO_FIREFOX=0
DO_FIREFOX_LINT=0
DO_SAFARI=0
DO_SAFARI_APP=0

NO_XCODE=0
WITH_SAFARI_APP=0
WITH_LINT=0
DERIVED_DATA_PATH="${DERIVED_DATA_PATH:-/tmp/shader-avatar-xcode-derived}"

TARGETS_SET=0
SAW_ALL=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    -h|--help)
      usage
      exit 0
      ;;
    --no-xcode)
      NO_XCODE=1
      shift
      ;;
    --safari-app)
      WITH_SAFARI_APP=1
      shift
      ;;
    --lint)
      WITH_LINT=1
      shift
      ;;
    --derived-data)
      if [[ $# -lt 2 || -z "$2" ]]; then
        echo "Error: --derived-data requires a directory path." >&2
        exit 1
      fi
      DERIVED_DATA_PATH="$2"
      shift 2
      ;;
    --derived-data=*)
      val="${1#--derived-data=}"
      if [[ -z "$val" ]]; then
        echo "Error: --derived-data requires a directory path." >&2
        exit 1
      fi
      DERIVED_DATA_PATH="$val"
      shift
      ;;
    -*)
      echo "Error: unknown option '$1'." >&2
      echo "Run '$0 --help' for usage." >&2
      exit 1
      ;;
    all)
      TARGETS_SET=1
      SAW_ALL=1
      DO_CWS=1
      DO_FIREFOX=1
      DO_SAFARI=1
      shift
      ;;
    extension|chrome)
      TARGETS_SET=1
      DO_EXTENSION=1
      shift
      ;;
    cws)
      TARGETS_SET=1
      DO_CWS=1
      shift
      ;;
    firefox)
      TARGETS_SET=1
      DO_FIREFOX=1
      shift
      ;;
    firefox-lint)
      TARGETS_SET=1
      DO_FIREFOX_LINT=1
      shift
      ;;
    safari|safari-xcode)
      TARGETS_SET=1
      DO_SAFARI=1
      shift
      ;;
    safari-app)
      TARGETS_SET=1
      DO_SAFARI_APP=1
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
  SAW_ALL=1
  DO_CWS=1
  DO_FIREFOX=1
  DO_SAFARI=1
fi

if [[ "$WITH_LINT" -eq 1 && ( "$DO_FIREFOX" -eq 1 || "$SAW_ALL" -eq 1 ) ]]; then
  DO_FIREFOX_LINT=1
fi

if [[ "$WITH_SAFARI_APP" -eq 1 && ( "$DO_SAFARI" -eq 1 || "$SAW_ALL" -eq 1 ) ]]; then
  DO_SAFARI_APP=1
fi

# Skip standalone extension rebuild when another Deno packager already calls buildExtension()
if [[ "$DO_CWS" -eq 1 || "$DO_FIREFOX" -eq 1 || "$DO_SAFARI" -eq 1 ]]; then
  DO_EXTENSION=0
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

XCODE_PROJECT="safari/Shader Avatar/Shader Avatar.xcodeproj"

if [[ "$DO_EXTENSION" -eq 1 || "$DO_CWS" -eq 1 || "$DO_FIREFOX" -eq 1 || "$DO_SAFARI" -eq 1 ]]; then
  require_cmd deno "install from https://deno.com/"
fi

if [[ "$DO_SAFARI" -eq 1 && "$NO_XCODE" -eq 0 ]]; then
  require_cmd xcrun "install Xcode command line tools or pass --no-xcode"
fi

if [[ "$DO_SAFARI_APP" -eq 1 ]]; then
  require_cmd xcodebuild "install Xcode on macOS to build Shader Avatar.app"
  if [[ "$NO_XCODE" -eq 1 && ! -d "$XCODE_PROJECT" ]]; then
    echo "Error: --no-xcode was passed and '$XCODE_PROJECT' does not exist yet." >&2
    exit 1
  fi
fi

if [[ "$DO_FIREFOX_LINT" -eq 1 ]]; then
  require_cmd npx "install Node.js/npm to run web-ext lint"
  if [[ "$DO_FIREFOX" -eq 0 && ! -d "dist/firefox/web-extension" ]]; then
    echo "Error: 'dist/firefox/web-extension' does not exist. Run '$0 firefox' first." >&2
    exit 1
  fi
fi

if [[ "$DO_EXTENSION" -eq 1 ]]; then
  echo "==> Building unpacked extension bundle (extension/)..."
  deno run --allow-read --allow-write scripts/build-extension.js
fi

if [[ "$DO_CWS" -eq 1 ]]; then
  echo "==> Packaging Chrome Web Store release (dist/cws/)..."
  deno run --allow-read --allow-write scripts/package-cws.js
fi

if [[ "$DO_FIREFOX" -eq 1 ]]; then
  echo "==> Building and auditing Firefox MV3 extension (dist/firefox/)..."
  deno run --allow-read --allow-write scripts/build-firefox.js
fi

if [[ "$DO_FIREFOX_LINT" -eq 1 ]]; then
  echo "==> Linting Firefox extension with web-ext..."
  npx --yes web-ext lint -s dist/firefox/web-extension
fi

if [[ "$DO_SAFARI" -eq 1 ]]; then
  if [[ "$NO_XCODE" -eq 1 ]]; then
    echo "==> Building Safari Web Extension bundle (dist/safari/web-extension/, --no-xcode)..."
    deno run --allow-read --allow-write --allow-run scripts/build-safari.js --no-xcode
  else
    echo "==> Building Safari Web Extension bundle and Xcode project..."
    if [[ -n "${SAFARI_BUNDLE_ID:-}" ]]; then
      deno run --allow-read --allow-write --allow-run scripts/build-safari.js --bundle-id "$SAFARI_BUNDLE_ID"
    else
      deno run --allow-read --allow-write --allow-run scripts/build-safari.js
    fi
  fi
fi

if [[ "$DO_SAFARI_APP" -eq 1 ]]; then
  echo "==> Building unsigned macOS Debug app (derivedData: $DERIVED_DATA_PATH)..."
  xcodebuild -project "$XCODE_PROJECT" \
    -scheme "Shader Avatar (macOS)" \
    -configuration Debug \
    -derivedDataPath "$DERIVED_DATA_PATH" \
    CODE_SIGNING_ALLOWED=NO \
    build
  echo "Built app: $DERIVED_DATA_PATH/Build/Products/Debug/Shader Avatar.app"
fi

echo "Done."
