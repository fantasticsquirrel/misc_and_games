# Modular Kart Racer vehicle art — host prototype

This is a real **headless-Blender-authored** component pack, not the five older whole-kart studies. It has three distinct chassis (`race`, `dune`, `quad`), five wheel kits (`slick`, `grooved`, `knobby`, `sand_paddle`, `trail`) and seven optional accessories (`splitter`, `wing`, `number_plate`, `air_intake`, `bash_guard`, `cargo_rack`, `lightbar`). Each of the 15 components has its own editable `.blend` and corresponding `.glb`. `manifest.json` lists fit and Godot-space sockets. A `none` optional accessory is represented by omitting the mesh, not a sixteenth asset.

`chassis/*.glb` has no baked wheels/accessories. Each chassis exports `Wheel_FL/FR/RL/RR`, `FrontMount`, `RearMount`, `UtilityMount` and universal `DriverSeat` empties. Mount a wheel kit at each wheel socket, and a compatible accessory under its slot socket, without moving the mesh twice. The mesh origin is the existing game visual pivot: add 0.86 m above the road-contact plane. Godot forward is `-Z`; the Blender source was authored `+Y` forward.

The race kart is low and aero; the dune buggy has a roll-cage/high-clearance profile; the four-wheeler has a separate straddle seat, handlebars, exposed frame and footrests. In this combined [host-playable integration slice](../../../../docs/plans/kart-racer-playable-modular-slice.md), compatible parts are selected in a 3D garage, mounted on all four racers and preserved in separate garage/race saves. Any selectable racer can drive any family; racer identities are labels/saved IDs, **not separate driver meshes**. Real on-road/offroad family profiles remain provisional; painted course zones have no different traction.

Rebuild from repository root (Blender 4.0.2):

```sh
blender --background --factory-startup --python-exit-code 1 --python tools/blender_karts/modular_build.py -- all
blender --background --factory-startup --python-exit-code 1 --python tools/blender_karts/modular_render.py
```

From `godot/kart-racer/`, run `python3 -m unittest discover -s tests -p 'test_modular_kart_assets.py' -v`, then the pinned Godot 4.7.2 with `--headless --path . --script res://tests/test_modular_kart_import.gd`. For **host-only** Godot renders, set `MODULAR_KART_EVIDENCE` to an existing absolute `previews/` directory and run the same script under `xvfb-run` without `--headless`. The Python test rebuilds every asset twice and asserts repeatable GLB bytes; the Godot test imports and assembles **all 72 compatible wheel × front × rear × utility combinations**, including `none` in all optional slots. The separate `test_modular_collision_footprint.gd` checks all 72 imported visual envelopes against family contact extents.

`previews/families-front.png`, `families-rear.png` and `wheel-and-accessory-swaps.png` are Blender Cycles renders from assembled exported GLBs. `previews/godot-assembled-*.png` are real **Godot host renders**, not Android screenshots. Separately captured host race scenes prove on-course mounting, but do not establish LOD/draw-call budgets, installed-phone appearance/performance, exact APK or release approval.

## Bounded visual refinement

The approved original [concept sheets and reference brief](../../../../docs/art/kart-refinement/brief.md) guided the silhouettes, not the mechanics or brand identity. The race kart keeps its separate wing/splitter and now has a loft-matched cream nose flash, exposed front/rear braces, and a compact rear cooler/fan/exhaust. The buggy has an olive body with four amber **molded arch shells**, real paired front/rear helical springs on distinct dampers, rear cage X-braces and a vent. The blue quad keeps its straddle seat, bars and footrests while gaining a central finned motor, swept fender shells, a front cowl/lamp, double-arm/shock treatment and a rear drive case. Concept-sheet handguards, a storage box, a fan-like bolt-on engine kit and manufacturer-specific panels were **not** added as incompatible or invented accessories.

Chassis exported triangle / mesh counts: `race 13,132 / 40`, `dune 13,136 / 52`, `quad 10,348 / 58`. The respective earlier triangle counts were `11,304`, `13,848`, `11,160`; each remains below the 20% growth cap. No socket, compatible part, wheel radius or accessory ID changed; v1 wheel/accessory vertex/index buffers remain identical after the full rebuild. All 15 `.blend` sources remain independently editable, paired with GLBs. The host studio uses subdued lighting and a lower rear camera; the current headless Blender build lacks OpenImageDenoise, so the 64-sample Cycles PNGs can retain slight grain. These are host images only, not measured Android draw calls/FPS.
