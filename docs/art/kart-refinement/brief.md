# Kart Racer modular vehicles — visual refinement brief

> Source comparison and original concept references, **not** a claim that manufacturer parts are in this game. Keep the three independently editable Blender chassis and every catalog fit. Do not copy brand marks, proprietary body panels, liveries, or a manufacturer's identifiable trade dress.

## Comparison against published vehicle references

- **Race kart / race-car style.** Birel ART's S18 kart brochure shows low sidework/nose panels surrounding an exposed small racing chassis, driver seat and mechanical hardware; wheel, pedal and steering components remain visually readable.[1] Our red race chassis already has a good tapered identity, but the rear and axle zones are sparse and the simple studio lighting washes out the red. Keep the original race-car-shaped nose, reveal bracing and compact rear cooling/powertrain detail, and make the seat/steering zone legible. Do **not** bake its optional wing or splitter into the chassis.
- **Dune buggy.** Can-Am's Maverick R imagery emphasizes a protective cage, prominent open wheel travel and suspension, strong front protection and clearance.[2] Our buggy has a cage and broad stance but its suspension is visually just thin straight struts; fenders read as simple discs. Add cage triangulation, paired front/rear spring-damper shapes, stronger shaped fender lips and an engine/rear vent treatment. Keep bash guard, cargo rack and light bar as separate accessories. This is a stylized kart, not a copy of a full-size UTV.
- **Four-wheeler / quad.** Honda's TRX250X sports ATV shows a straddle seat, handlebars, four isolated fenders and exposed chassis/powertrain.[3] Our new quad already has a saddle and handlebars but lacks a recognizable motor and its thin circular fenders make it look skeletal. Add a central motor with cooling/mechanical surfaces, distinct sculpted fender edges, footrest and visible front A-arm/shock detail without changing the universal driver-seat and wheel socket contract.

**Design inference:** Polished physical hardware and class-specific proportions are more useful here than piling on generic boxes or changing colors. All three need a strong rear as well as front three-quarter view and readable silhouettes at a small mobile preview size. These are qualitative art goals derived from the references and current renders, not measured vehicle specifications.

## Original Codex image-generation inspiration

- [`concept-families.png`](concept-families.png): original visual hypotheses for three families, front/rear and part clusters.
- [`concept-interchangeable-parts.png`](concept-interchangeable-parts.png): stylized three-family/parts board, emphasizing shared mounting seams, shock placement and tire identities.

Both are **AI-generated ideas** using our own earlier host asset renders as layout guides. They are not product photographs, design blueprints, licensed assets, production models or evidence that a mesh exists. Do not trace/copy ambiguous mounts or invented labels; verify every proposed part in actual `.blend`/`.glb` and Godot assembly.

## Bounded implementation and evidence

1. Preserve the original five whole-kart studies and the modular-v1 handoff ZIP (rollback SHA-256 `d826579efcdc86df6fabba1247d7d343af96de3a555b0764120a76774f63d776`). Only refine `tools/blender_karts/modular_build.py`, `modular_render.py`, and regenerated `art/modular_karts/` sources/exports/previews. No game physics, save schema, runtime garage, class-balanced AI, APK or Hub identity changes.
2. Before mesh changes, add a failing asset regression requiring physically present, nonempty race rear cooling/bracing, buggy paired shock/cage crossbrace, quad motor/fender/shock treatment. Assert the **three chassis, five wheel kits and seven accessory IDs and compatibility matrix remain exactly the same**, four wheel socket positions/driver seat axes remain stable, no removable part bakes into chassis, and wheel contact remains on the road. Tests must inspect actual GLB nodes/geometry, not source strings alone.
3. Rebuild through headless Blender; pass repeatable-GLB export, real Godot GLB import/assembly for all catalog combinations, full host Python/GDScript suites, and front/rear/swap host renders. Inspect the finished pixels, especially rear powertrain, buggy cage and quad rider ergonomics; correct visual failures and rerun exact-tree tests.
4. Keep mobile complexity bounded. Modular-v1 GLB baseline: race chassis **11,304** triangles / **30** mesh objects; dune **13,848** / **36**; quad **11,160** / **43**. Add only details with gameplay-camera value; cap each chassis at approximately **20% above its baseline triangles** unless justified by measured visibility and performance. Current per-wheel GLBs already have 18–20 mesh objects; avoid multiplying tiny detail. Mobile draw calls/FPS remain unmeasured until a device trial.
5. Render one detailed studio front/rear board and one actual **Godot-host** assembly board with at least a wheel swap and accessory swap. Label image-generation concepts separately from these real renders. No device or release claims.

The course is being generated in a different isolated worktree and must not be altered by this vehicle art pass.

## Sources

[1] https://www.birelart.com/assets/elfinder-2/files/download/brochure/BirelART-S18.pdf
[2] https://can-am.brp.com/off-road/ca/en/models/previous-models/2026/maverick-r.html
[3] https://powersports.honda.com/atv/sport/trx250x
