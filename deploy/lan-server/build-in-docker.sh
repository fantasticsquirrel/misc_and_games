#!/usr/bin/env bash
set -Eeuo pipefail
IFS=$'\n\t'
umask 077

die() { printf 'Disposable Docker build refused: %s\n' "$*" >&2; exit 1; }

[[ ${EUID:-$(id -u)} -ne 0 ]] || die 'run as an unprivileged host user'
[[ $(id -g) -ne 0 ]] || die 'the unprivileged host user must not use the root group'
[[ $# -le 1 ]] || die 'usage: ./deploy/lan-server/build-in-docker.sh [OUTPUT_DIRECTORY]'
for tool in docker git tar mktemp realpath id; do command -v "$tool" >/dev/null 2>&1 || die "missing host tool: $tool"; done

script_path=$(realpath -- "$0")
script_dir=$(dirname -- "$script_path")
repository=$(realpath -- "$script_dir/../..")
output_directory=${1:-"$repository/artifacts"}
mkdir -p -- "$output_directory"
output_directory=$(realpath -- "$output_directory")
[[ -d $output_directory && ! -L $output_directory && -w $output_directory ]] || die 'output directory must be a writable real directory'
[[ $output_directory != *','* ]] || die 'output directory cannot contain a comma because Docker mount syntax cannot represent it safely'

temporary=$(mktemp -d "${TMPDIR:-/tmp}/lgh-docker-build.XXXXXXXX")
temporary_index="$temporary/index"
temporary_objects="$temporary/objects"
context="$temporary/context"
image_id=''
cleanup() {
  if [[ -n $image_id ]]; then docker image rm --force "$image_id" >/dev/null 2>&1 || true; fi
  [[ $temporary == /tmp/lgh-docker-build.* || $temporary == "${TMPDIR:-/tmp}"/lgh-docker-build.* ]] && rm -rf --one-file-system -- "$temporary"
}
trap cleanup EXIT INT TERM HUP

# A private index captures tracked working-tree edits without copying the checkout,
# .git, ignored files, or .hermes into the Docker context. New blobs and the
# temporary tree go to a private object directory, leaving the repository's Git
# database and real index untouched.
mkdir -p -- "$temporary_objects"
repository_objects=$(realpath -- "$(git -C "$repository" rev-parse --git-path objects)")
export GIT_INDEX_FILE=$temporary_index
export GIT_OBJECT_DIRECTORY=$temporary_objects
export GIT_ALTERNATE_OBJECT_DIRECTORIES=$repository_objects
git -C "$repository" read-tree HEAD
git -C "$repository" add --update -- .
git -C "$repository" add --force -- \
  deploy/lan-server/Dockerfile.build \
  deploy/lan-server/build-in-docker.sh \
  deploy/lan-server/fetch-node-runtime.mjs
tree=$(git -C "$repository" write-tree)
mkdir -p -- "$context"
git -C "$repository" archive --format=tar "$tree" | tar -xf - -C "$context"
unset GIT_INDEX_FILE GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES

revision=$(git -C "$repository" rev-parse HEAD)
source_epoch=$(git -C "$repository" show -s --format=%ct HEAD)
tree_state=clean
git -C "$repository" diff --quiet -- . || tree_state=modified
[[ -z $(git -C "$repository" status --porcelain --untracked-files=all -- \
  deploy/lan-server/Dockerfile.build deploy/lan-server/build-in-docker.sh deploy/lan-server/fetch-node-runtime.mjs) ]] || tree_state=modified

image_id=$(docker build --quiet --pull \
  --file "$context/deploy/lan-server/Dockerfile.build" \
  --build-arg "BUILDER_UID=$(id -u)" \
  --build-arg "BUILDER_GID=$(id -g)" \
  "$context")
[[ -n $image_id ]] || die 'Docker did not return a built image ID'

docker run --rm --init --cap-drop=ALL --security-opt=no-new-privileges \
  --env "LGH_SOURCE_REVISION=$revision" \
  --env "LGH_SOURCE_TREE_STATE=$tree_state" \
  --env "SOURCE_DATE_EPOCH=$source_epoch" \
  --mount "type=bind,src=$output_directory,dst=/output" \
  "$image_id"
