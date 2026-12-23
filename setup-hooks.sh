#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: ./setup-hooks.sh [options]

Configures local Git hooks to use .githooks/ in this repository.

Options:
  --status       Show current core.hooksPath and pre-push hook status
  --uninstall    Unset local core.hooksPath
  -h, --help     Show this help message and exit

Examples:
  ./setup-hooks.sh
  ./setup-hooks.sh --status
  ./setup-hooks.sh --uninstall
EOF
}

MODE="install"

while [[ $# -gt 0 ]]; do
  case "$1" in
    -h|--help)
      usage
      exit 0
      ;;
    --status)
      if [[ "$MODE" == "uninstall" ]]; then
        echo "Error: cannot combine --status with --uninstall." >&2
        exit 1
      fi
      MODE="status"
      shift
      ;;
    --uninstall)
      if [[ "$MODE" == "status" ]]; then
        echo "Error: cannot combine --uninstall with --status." >&2
        exit 1
      fi
      MODE="uninstall"
      shift
      ;;
    *)
      echo "Error: unknown argument '$1'." >&2
      echo "Run '$0 --help' for usage." >&2
      exit 1
      ;;
  esac
done

if ! command -v git >/dev/null 2>&1; then
  echo "Error: 'git' is required." >&2
  exit 1
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

if ! git rev-parse --git-dir >/dev/null 2>&1; then
  echo "Error: '$ROOT_DIR' is not a Git repository." >&2
  exit 1
fi

HOOK_PATH="$ROOT_DIR/.githooks/pre-push"

if [[ "$MODE" == "status" ]]; then
  current_path="$(git config --local --get core.hooksPath || true)"
  if [[ -n "$current_path" ]]; then
    echo "core.hooksPath: $current_path"
  else
    echo "core.hooksPath: (unset)"
  fi

  if [[ -x "$HOOK_PATH" ]]; then
    echo "pre-push hook: $HOOK_PATH (executable)"
  elif [[ -f "$HOOK_PATH" ]]; then
    echo "pre-push hook: $HOOK_PATH (not executable)"
  else
    echo "pre-push hook: $HOOK_PATH (missing)"
  fi
  exit 0
fi

if [[ "$MODE" == "uninstall" ]]; then
  if git config --local --get core.hooksPath >/dev/null 2>&1; then
    git config --local --unset core.hooksPath
    echo "Unset local core.hooksPath."
  else
    echo "Local core.hooksPath is already unset."
  fi
  exit 0
fi

if [[ ! -d "$ROOT_DIR/.githooks" || ! -f "$HOOK_PATH" ]]; then
  echo "Error: '$HOOK_PATH' does not exist." >&2
  exit 1
fi

chmod +x "$HOOK_PATH"
git config --local core.hooksPath .githooks
echo "Configured local Git hooks: core.hooksPath=.githooks"
echo "Active pre-push hook: $HOOK_PATH"
