#!/usr/bin/env bash
# Rebuild route from game source, then authored Blender source, vehicle-free GLB and previews.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PROJECT="$ROOT/godot/kart-racer"
ART="$PROJECT/art/blender_course"
GODOT="${GODOT_BIN:-}"
if [[ -z "$GODOT" ]]; then
    GODOT="$(command -v godot || command -v godot4 || true)"
fi
if [[ -z "$GODOT" || ! -x "$GODOT" ]]; then
    echo 'Set GODOT_BIN to the Godot 4 executable' >&2
    exit 2
fi
BLENDER="${BLENDER_BIN:-$(command -v blender || true)}"
if [[ -z "$BLENDER" || ! -x "$BLENDER" ]]; then
    echo 'Set BLENDER_BIN to the Blender 4 executable' >&2
    exit 2
fi
mkdir -p "$ART"
GODOT_SILENCE_ROOT_WARNING=1 "$GODOT" --headless --path "$PROJECT" \
    --script "$ROOT/tools/blender_course/export_route.gd" -- "$ART/route.json"
"$BLENDER" -b --factory-startup -t "${BLENDER_THREADS:-2}" \
    --python "$ROOT/tools/blender_course/build_course.py" -- "$ART/route.json" "$ART"
echo "COURSE_BUILD_PASS $ART"
