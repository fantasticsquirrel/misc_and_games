#!/usr/bin/env bash
set -euo pipefail
IFS=$'\n\t'
umask 077

die() { printf 'Bundle build refused: %s\n' "$*" >&2; exit 1; }
note() { printf '%s\n' "$*" >&2; }

[[ ${EUID:-$(id -u)} -ne 0 ]] || die 'run this build as an unprivileged user, never through sudo/root'
[[ $# -le 1 ]] || die 'usage: ./deploy/lan-server/make-bundle.sh [OUTPUT_DIRECTORY]'

script_path=$(realpath -- "$0")
script_dir=$(dirname -- "$script_path")
repository=$(realpath -- "$script_dir/../..")
output_directory=${1:-"$repository/artifacts"}
mkdir -p -- "$output_directory"
output_directory=$(realpath -- "$output_directory")
[[ ! -L "$output_directory" && -d "$output_directory" && -w "$output_directory" ]] || die 'output directory must be a writable real directory'

for tool in node npm git tar gzip sha256sum find cp mv chmod mktemp jq xargs sort awk sed; do
  command -v "$tool" >/dev/null 2>&1 || die "missing required build tool: $tool"
done
node_version=$(node -p 'process.versions.node')
node -e 'const [a,b]=process.versions.node.split(".").map(Number);if(a<22||(a===22&&b<22)||a>=25)process.exit(1)' \
  || die "Node $node_version is unsupported; use >=22.22.0 and <25"

temporary=$(mktemp -d "${TMPDIR:-/tmp}/lgh-lan-bundle.XXXXXXXX")
cleanup() { rm -rf -- "$temporary"; }
trap cleanup EXIT INT TERM HUP

note 'Installing the reviewed lockfile as the unprivileged build user (lifecycle scripts disabled)...'
(cd "$repository" && npm ci --ignore-scripts)
note 'Typechecking and building the reviewed server sources as the unprivileged build user...'
(cd "$repository" && npm run typecheck --workspace server && npm run build --workspace server)

stage="$temporary/stage"
root="$stage/little-game-hub-lan"
mkdir -p -- "$root/payload/runtime" "$root/payload/docs"
node "$script_dir/assemble-runtime.mjs" "$repository" "$root/payload/runtime"
cp -- "$script_dir/Install" "$root/Install"
cp -- "$repository/docs/multiplayer/OPERATIONS.md" "$root/payload/docs/OPERATIONS.md"
cp -- "$repository/THIRD_PARTY_NOTICES.md" "$root/payload/THIRD_PARTY_NOTICES.md"

content_manifest="$temporary/content.sha256"
# The privileged launcher is part of release identity, not merely the outer transfer manifest.
(cd "$root" && find Install payload -type f -print0 | sort -z | xargs -0 sha256sum) >"$content_manifest"
version=$(node -p "require('$repository/package.json').version")
revision=$(git -C "$repository" rev-parse HEAD)
tree_state=clean
[[ -z $(git -C "$repository" status --porcelain --untracked-files=all -- package.json package-lock.json server packages deploy/lan-server docs/multiplayer/OPERATIONS.md THIRD_PARTY_NOTICES.md) ]] \
  || tree_state=modified
source_epoch=${SOURCE_DATE_EPOCH:-$(git -C "$repository" show -s --format=%ct HEAD)}
[[ $source_epoch =~ ^[0-9]+$ ]] || die 'SOURCE_DATE_EPOCH must contain only decimal digits'
content_digest=$({ cat "$content_manifest"; printf '%s\n' "$version" "$revision" "$tree_state" "$node_version" "$source_epoch"; } | sha256sum | awk '{print $1}')
release_id="${version}-${content_digest:0:16}"

jq -n \
  --arg releaseId "$release_id" \
  --arg applicationVersion "$version" \
  --arg sourceRevision "$revision" \
  --arg sourceTreeState "$tree_state" \
  --arg nodeVersion "$node_version" \
  --argjson sourceDateEpoch "$source_epoch" \
  '{schemaVersion:1,releaseId:$releaseId,applicationVersion:$applicationVersion,sourceRevision:$sourceRevision,sourceTreeState:$sourceTreeState,sourceDateEpoch:$sourceDateEpoch,builtWithNode:$nodeVersion,nodeRange:">=22.22.0 <25",buildSafety:"npm ci --ignore-scripts and reviewed local build scripts executed as an unprivileged user"}' \
  >"$root/payload/release.json"

find "$root" -type d -exec chmod 0755 {} +
find "$root" -type f -exec chmod 0644 {} +
chmod 0755 "$root/Install"
(cd "$root" && find Install payload -type f -print0 | sort -z | xargs -0 sha256sum) >"$root/MANIFEST.sha256"
chmod 0644 "$root/MANIFEST.sha256"

archive="$output_directory/little-game-hub-lan-${release_id}.tar.gz"
temporary_archive="$temporary/archive.tar.gz"
tar --sort=name --mtime="@$source_epoch" --owner=0 --group=0 --numeric-owner \
  --format=posix --pax-option=delete=atime,delete=ctime \
  -C "$stage" -cf - little-game-hub-lan | gzip -n -9 >"$temporary_archive"
mv -- "$temporary_archive" "$archive"
sha256sum "$archive" >"$archive.sha256"
chmod 0644 "$archive" "$archive.sha256"
note "Bundle: $archive"
note "Checksum: $archive.sha256"
