# Battleship generated ship artwork

These five production SVGs are **traced from image-generator output**, not raster images embedded in SVG wrappers and not manually authored ship paths.

## Provenance (2026-11-08)

1. OpenClaw `image_generate`, task `982aa405-9ff9-4859-9863-028322a498ae`, requested a monochrome five-row sheet: carrier (5), battleship (4), cruiser (3), submarine (3), destroyer (2), right-facing top-down flat vector line art, no text/water/shadow/perspective. Managed output: `battleship-five-ship-source---f3457951-2c40-47d5-a210-c3d6056cbb11.png`; retained here as `source-initial.png`.
2. Visual review rejected the initial sheet's side-profile mast/bridge protrusions. After `image_generate action=status` confirmed there was no active generation, a reference-image revision was requested, task `699b0323-30be-4dd7-bd30-6af19031608f`. Revision explicitly required true overhead deck plans, every bridge/turret/conning tower inside the hull, and removal of external upright masts. Managed output: `battleship-five-ship-topdown-source---24e08e5a-e12b-4085-bc1c-a638ece25f6c.png`; retained as `source-topdown.png` (1536×1024). This is the accepted production tracing source. No simultaneous generation requests were made.
3. `trace.py` uses Pillow grayscale threshold 120, a 5×5 maximum filter to strengthen small-scale ink, fixed non-overlapping row bands and foreground bounding boxes. An exterior flood fill derives the deck silhouette directly from generated ink. Potrace 1.16 traces each silhouette and ink mask independently with turdsize 8, alphamax 1, optimization tolerance 0.35. No ship geometry is hand-drawn.
4. Output in `mobile/src/games/battleship/art`: five standalone SVGs plus matching `ships.json` for React Native SVG. Each viewBox is `0 0 (ship-length × 100) 100`; affine normalization fits a consistent 64-unit hull beam with 6-unit end margins. This deliberate normalization makes the source silhouettes legible at grid scale while retaining distinct carrier runway/island, three/two/one-turret surface ships, and capsule submarine/conning tower. Two solid palette colors: deck `#dfe8e8`, ink `#18343b`.

Generation used the configured provider/model; the tool completion receipt did not disclose a model identifier, so none is asserted here. PNG is authoring-only; runtime uses paths, never source raster, remote URL, script, or external SVG references.

## Reproduce

System prerequisites: Python 3, Pillow, Potrace 1.16. No application dependency changes.

```sh
/usr/bin/python3 authoring/battleship-ships/trace.py
```

The script rewrites exactly the five SVGs and their matching path JSON. Source checksums are in `SHA256SUMS`. Original generator outputs remain unchanged.

## Visual review

The accepted source and a rendered five-type SVG contact sheet were inspected, including large and 30px-cell-size silhouettes. All five have separate hull/deck ink; no mast side-profiles remain. Carrier has runway and island, battleship three turrets, cruiser two, submarine capsule, destroyer one. Gameplay rotation, layering and privacy are independently verified by board tests and rendered gameplay evidence, not inferred from this authoring preview.
