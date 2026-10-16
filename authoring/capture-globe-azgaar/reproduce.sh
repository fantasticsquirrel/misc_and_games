#!/usr/bin/env bash
set -euo pipefail

readonly SOURCE_COMMIT='df28d5bc781614ec97fa6165337239b2ec011966'
readonly SOURCE_REPOSITORY='https://github.com/fantasticsquirrel/EDURPG.git'
readonly DEFAULT_SOURCE='/tmp/capture-globe-azgaar-source'
readonly SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

source_dir="${AZGAAR_SOURCE_DIR:-$DEFAULT_SOURCE}"

if [[ ! -d "$source_dir/.git" ]]; then
  git clone --filter=blob:none --no-checkout "$SOURCE_REPOSITORY" "$source_dir"
  git -C "$source_dir" checkout --detach "$SOURCE_COMMIT"
fi

actual_commit="$(git -C "$source_dir" rev-parse HEAD)"
if [[ "$actual_commit" != "$SOURCE_COMMIT" ]]; then
  echo "Refusing source checkout at $actual_commit; expected $SOURCE_COMMIT" >&2
  exit 1
fi

if ! git -C "$source_dir" diff --quiet || ! git -C "$source_dir" diff --cached --quiet; then
  echo "Refusing a pinned source checkout with tracked changes: $source_dir" >&2
  exit 1
fi

if [[ "${AZGAAR_SKIP_INSTALL:-0}" != '1' ]]; then
  npm ci --prefix "$source_dir"
fi

npm run build --prefix "$source_dir"

if [[ -z "${PLAYWRIGHT_CHROMIUM_EXECUTABLE:-}" ]]; then
  for browser in google-chrome chromium chromium-browser; do
    if command -v "$browser" >/dev/null 2>&1; then
      export PLAYWRIGHT_CHROMIUM_EXECUTABLE="$(command -v "$browser")"
      break
    fi
  done
fi

node "$SCRIPT_DIR/capture.mjs" \
  --source "$source_dir" \
  --output "$SCRIPT_DIR/evidence"

node "$SCRIPT_DIR/validate.mjs" "$SCRIPT_DIR/evidence"
