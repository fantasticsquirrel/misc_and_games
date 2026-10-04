# Kart Racer — Blender course asset (vehicle-free GLB; host-integrated)

The playable host game mounts the editor-imported `kart_course.glb` as its visual course. `kart_course.blend` is the editable source (named route, paint, wayfinding, landscape and studio collections); the GLB exports only the 45 selected course objects, no vehicle, camera or studio lights. `track_math.gd` supplies analytic road/ground geometry, `kart_sim.gd` uses it for contact, and `race_progress.gd` governs gate order. `course_builder.gd` still builds procedural visual terrain, while its overlapping road/shoulder render bands are hidden. Race-save schema and garage preferences evolved in the separate game integration; the older approved v2 APK was not changed.

## Rebuild

```sh
blender --version
/path/to/Godot_v4.x --version
GODOT_BIN=/path/to/Godot_v4.x bash tools/blender_course/build.sh
GODOT_BIN=/path/to/Godot_v4.x GODOT_SILENCE_ROOT_WARNING=1 /usr/bin/python3 -m pytest -v godot/kart-racer/tests/test_blender_course_pipeline.py
```

Run commands from the repository root. The build uses Godot to sample 192 route segments and the four `RaceProgress.gate_t` planes into `route.json`, checks hashes of both gameplay source scripts before modeling, creates the `.blend`/`.glb`, then renders two Blender 1280×720 PNGs. `BLENDER_BIN` and `BLENDER_THREADS` are optional overrides (default two threads). No Blender script reimplements the 448.5 m analytical closed route; its two 50 m straights, shallow S-bends and wide outer turns are derived from the exported edge positions (road rise +0.012 m; curb/wayfinding are visual overlays). The 220×220 m terrain covers the route and graded shoulders. Checkpoints are empty GLB transforms at the real game gate centers, while the corresponding visible pairs of beacons stand outside the full shoulder plus a safety margin.

Optional repeatable **Godot host GLB import** preview on Linux with Xvfb/Mesa:

```sh
xvfb-run -a -s '-screen 0 1280x720x24' env LIBGL_ALWAYS_SOFTWARE=1 GODOT_SILENCE_ROOT_WARNING=1 \
  /path/to/Godot_v4.x --audio-driver Dummy --path godot/kart-racer \
  --rendering-method gl_compatibility --resolution 1280x720 \
  --script "$PWD/tools/blender_course/capture_host.gd"
```

`test_blender_course_import.gd` imports the **actual GLB** through `GLTFDocument`: checks all 193 sample centers, forward tangents, widths and road/shoulder heights against `TrackMath.surface_height`, road and shoulder vertices at 24 spaced positions, terrain bounds, all four gate marker transforms against `RaceProgress`, and every vertex of the beacon/landmark/dune props for clearance. Python tests additionally check route freshness, real `.blend`/GLB signatures, camera-free GLB, bounded geometry and two host preview images. The `.blend` can be reopened in Blender and has 192 editable road quads.

## Files and art direction

- `route.json` — generated Godot track/gate samples; `track_math_sha256` and `race_progress_sha256` guard stale input.
- `kart_course.blend` — Blender 4 source with 47 objects including two studio-only objects.
- `kart_course.glb` — portable visual-only environment; **no collision mesh, vehicle, or camera**.
- `course-overview.png`, `course-driver.png` — Blender Eevee renders.
- `course-godot-overview.png`, `course-godot-driver.png` — standalone host/Mesa imports of the exact GLB, not a screenshot of integrated play.

Slate paved road, dust-toned road film and mixed-slate zones are **visual themes only**. Matching gravel, segmented curbs, dashed racing guide, flat infield lagoon, grounded sandstone mounds and roadside light towers provide legible turns/wayfinding. Gameplay currently distinguishes only road versus offroad: no new loose/mixed traction behavior is implied. The open landscape intentionally has no overpass, bridge or driveable road crossing.

The standalone course previews do **not** prove integration on their own. The later host game captures and source-scene tests show the mounted course and real modular vehicles; the Android-preset **host PCK** test separately checks imported scene loading after export. None proves Android load time, draw-call/GPU cost, device framerate, touch or phone fit. Mobile optimization and an installed-device trial remain open. The small accent geometry and lagoon are visual surfaces only; Godot's analytic ground is still authoritative.
