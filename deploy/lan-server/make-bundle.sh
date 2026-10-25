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

for tool in node npm tar gzip sha256sum find cp mv chmod mktemp jq xargs sort awk sed; do
  command -v "$tool" >/dev/null 2>&1 || die "missing required build tool: $tool"
done
node_version=$(node -p 'process.versions.node')
node -e 'const [a,b]=process.versions.node.split(".").map(Number);if(a<22||(a===22&&b<22)||a>=25)process.exit(1)' \
  || die "Node $node_version is unsupported; use >=22.22.0 and <25"

temporary=$(mktemp -d "${TMPDIR:-/tmp}/lgh-lan-bundle.XXXXXXXX")
cleanup() { rm -rf -- "$temporary"; }
trap cleanup EXIT INT TERM HUP

if [[ -n ${LGH_SOURCE_REVISION:-} || -n ${LGH_SOURCE_TREE_STATE:-} ]]; then
  [[ ${LGH_SOURCE_REVISION:-} =~ ^[0-9a-f]{40}$ ]] || die 'LGH_SOURCE_REVISION must be one full Git object ID'
  [[ ${LGH_SOURCE_TREE_STATE:-} == clean || ${LGH_SOURCE_TREE_STATE:-} == modified ]] || die 'LGH_SOURCE_TREE_STATE must be clean or modified'
  revision=$LGH_SOURCE_REVISION
  tree_state=$LGH_SOURCE_TREE_STATE
else
  command -v git >/dev/null 2>&1 || die 'missing required build tool: git'
  revision=$(git -C "$repository" rev-parse HEAD)
  tree_state=clean
  [[ -z $(git -C "$repository" status --porcelain --untracked-files=all -- package.json package-lock.json server packages deploy/lan-server docs/multiplayer/OPERATIONS.md docs/multiplayer/QUICKSTART.md THIRD_PARTY_NOTICES.md) ]] \
    || tree_state=modified
fi

note 'Installing the reviewed lockfile as the unprivileged build user (lifecycle scripts disabled)...'
(cd "$repository" && npm ci --ignore-scripts)
note 'Typechecking and building the reviewed server sources as the unprivileged build user...'
(cd "$repository" && npm run typecheck --workspace server && npm run build --workspace server)

stage="$temporary/stage"
root="$stage/little-game-hub-lan"
mkdir -p -- "$root/payload/runtime" "$root/payload/docs"
node "$script_dir/assemble-runtime.mjs" "$repository" "$root/payload/runtime"

note 'Fetching the pinned official Node.js 22 Linux x64 runtime as the unprivileged build user...'
node_download="$temporary/node-download"
node_provenance=$(node "$script_dir/fetch-node-runtime.mjs" "$node_download")
bundled_node_version=$(jq -er '.version|select(test("^22\\.[0-9]+\\.[0-9]+$"))' <<<"$node_provenance")
bundled_node_archive=$(jq -er '.archive|select(test("^node-v22\\.[0-9]+\\.[0-9]+-linux-x64\\.tar\\.gz$"))' <<<"$node_provenance")
bundled_node_sha256=$(jq -er '.sha256|select(test("^[0-9a-f]{64}$"))' <<<"$node_provenance")
node_extracted="$temporary/node-extracted"
mkdir -p -- "$node_extracted" "$root/payload/runtime/node/bin"
tar -xzf "$node_download/$bundled_node_archive" -C "$node_extracted" \
  "node-v$bundled_node_version-linux-x64/bin/node" \
  "node-v$bundled_node_version-linux-x64/LICENSE"
cp -- "$node_extracted/node-v$bundled_node_version-linux-x64/bin/node" "$root/payload/runtime/node/bin/node"
cp -- "$node_extracted/node-v$bundled_node_version-linux-x64/LICENSE" "$root/payload/runtime/node/LICENSE"
cp -- "$node_download/SHASUMS256.txt" "$root/payload/runtime/node/SHASUMS256.txt"
cp -- "$node_download/$bundled_node_archive.sha256" "$root/payload/runtime/node/archive.sha256"
chmod 0755 "$root/payload/runtime/node/bin/node"
[[ $("$root/payload/runtime/node/bin/node" -p 'process.versions.node') == "$bundled_node_version" ]] \
  || die 'extracted official Node runtime reports an unexpected version'
cp -- "$script_dir/Install" "$root/Install"
cp -- "$script_dir/Host" "$root/Host"
mkdir -p -- "$root/payload/runtime/desktop"
cp -- "$script_dir/repair-recovery.py" "$root/payload/runtime/desktop/repair-recovery.py"
cp -- "$script_dir/desktop/host.py" "$script_dir/desktop/little-game-hub-host.desktop" "$root/payload/runtime/desktop/"
cp -- "$script_dir/desktop/README.md" "$root/payload/docs/UBUNTU-HOST.md"
cp -- "$repository/docs/multiplayer/OPERATIONS.md" "$root/payload/docs/OPERATIONS.md"
cp -- "$repository/docs/multiplayer/QUICKSTART.md" "$root/payload/docs/QUICKSTART.md"
cp -- "$repository/THIRD_PARTY_NOTICES.md" "$root/payload/THIRD_PARTY_NOTICES.md"

content_manifest="$temporary/content.sha256"
# The privileged launcher is part of release identity, not merely the outer transfer manifest.
(cd "$root" && find Install Host payload -type f -print0 | sort -z | xargs -0 sha256sum) >"$content_manifest"
version=$(node -p "require('$repository/package.json').version")
if [[ -n ${SOURCE_DATE_EPOCH:-} ]]; then
  source_epoch=$SOURCE_DATE_EPOCH
elif command -v git >/dev/null 2>&1 && git -C "$repository" cat-file -e "$revision^{commit}" 2>/dev/null; then
  source_epoch=$(git -C "$repository" show -s --format=%ct "$revision")
else
  die 'SOURCE_DATE_EPOCH is required when the source commit is unavailable in this archive-only build'
fi
[[ $source_epoch =~ ^[0-9]+$ ]] || die 'SOURCE_DATE_EPOCH must contain only decimal digits'
content_digest=$({ cat "$content_manifest"; printf '%s\n' "$version" "$revision" "$tree_state" "$node_version" "$bundled_node_version" "$bundled_node_archive" "$bundled_node_sha256" "$source_epoch"; } | sha256sum | awk '{print $1}')
release_id="${version}-${content_digest:0:16}"

jq -n \
  --arg releaseId "$release_id" \
  --arg applicationVersion "$version" \
  --arg sourceRevision "$revision" \
  --arg sourceTreeState "$tree_state" \
  --arg nodeVersion "$node_version" \
  --arg bundledNodeVersion "$bundled_node_version" \
  --arg bundledNodeArchive "$bundled_node_archive" \
  --arg bundledNodeSha256 "$bundled_node_sha256" \
  --argjson sourceDateEpoch "$source_epoch" \
  --argjson protocolVersion "$(jq -er .protocolVersion "$root/payload/runtime/runtime-protocol.json")" \
  --argjson supportedGames "$(cat "$root/payload/runtime/runtime-games.json")" \
  --argjson schemaMigrations "$(cat "$root/payload/runtime/schema-migrations.json")" \
  '{schemaVersion:1,protocolVersion:$protocolVersion,supportedGames:$supportedGames,schemaMigrations:$schemaMigrations,releaseId:$releaseId,applicationVersion:$applicationVersion,sourceRevision:$sourceRevision,sourceTreeState:$sourceTreeState,sourceDateEpoch:$sourceDateEpoch,builtWithNode:$nodeVersion,nodeRange:">=22.22.0 <23",bundledNodeVersion:$bundledNodeVersion,bundledNodeArchive:$bundledNodeArchive,bundledNodeSha256:$bundledNodeSha256,buildSafety:"official Node SHASUMS256 verified; npm ci --ignore-scripts and reviewed local build scripts executed as an unprivileged user"}' \
  >"$root/payload/release.json"

find "$root" -type d -exec chmod 0755 {} +
find "$root" -type f -exec chmod 0644 {} +
chmod 0755 "$root/Install" "$root/Host"
chmod 0755 "$root/payload/runtime/node/bin/node"
(cd "$root" && find Install Host payload -type f -print0 | sort -z | xargs -0 sha256sum) >"$root/MANIFEST.sha256"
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
