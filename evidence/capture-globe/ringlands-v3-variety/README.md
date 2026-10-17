# Ringlands v3 asymmetric-world evidence

This directory records the bounded `ringlands-v3` redesign. It does not replace
the broader Capture lifecycle, PostgreSQL/TLS, installed-device, or physical-LAN
release gates.

## Provenance and compatibility

- Work began from `ebe1c03c7574d1f0c8603c66198c8214715cee7f` on
  `feature/capture-the-globe`.
- `before-v2/` is a byte-for-byte copy of the genuine exported v2 evidence
  checked in by that commit. It preserves fitted full/component and 1.44×
  close-up phone/tablet views; it is not a reconstruction made after v3.
- Pre-change SHA-256 values for the v2 generated artifact, generator, and layout
  were recorded before editing. The final comparison confirms all three files
  are unchanged.
- Runtime IDs `ringlands` and `ringlands-v2` remain in shared type/state/map
  validation. Only the offline and LAN new-match Ringlands choice advances to
  `ringlands-v3`.

## Geometry proof

`generator-audit.json` comes from the pinned Shapely 2.1.2 host interpreter.
The deterministic source has 48 territories split 20/9/11/8 across four
unequal regions with +9/+5/+7/+4 bonuses. It records 15 land components, 15
multipart territories, one hole, 74 exact shared-border land edges, seven
separately declared sea routes, and connected region/map graphs. Overlap, gap,
excess, and symmetric-difference areas are all zero.

The focused Python suite independently reconstructs the emitted territory
polygons and authored continent union, measures every pairwise intersection and
coverage difference, re-derives every land edge from boundary intersection,
proves every sea route lacks a land border, and recomputes each strict interior
polylabel. Generator bytes are reproduced and compared with the checked-in
TypeScript artifact.

## Exported-app visual and interaction proof

`after-v3/` comes from an actual Expo web export served over exact loopback and
rendered by headless Chromium software graphics:

- `ringlands-v3-full-{phone,tablet}.png`: fitted full app at 320×640 and
  1024×768.
- `ringlands-v3-component-{phone,tablet}.png`: the actual fitted map component.
- `ringlands-v3-closeup-{phone,tablet}.png`: the component after two Zoom-in
  actions (1.44×).
- `ringlands-v3-selected-{phone,tablet}.png`: selected-territory evidence.
- `capture-globe-results.json`: 48 rendered territory controls plus touch
  selection, distinct-contact pinch, single-contact pan, wheel suppression,
  Fit, Reset, 2–8-seat setup, card art, and zero captured page/console/HTTP
  errors at both sizes.

Original-resolution inspection confirms the composition is not a repeated
3×2 grid or radial blob set: the west is a sprawling supercontinent, the middle
is a narrow north–south spine, the east is a crescent around a large sea, and
the south is an irregular smaller landmass. Detached satellites and open ocean
remain visible at fit. Territory names intentionally remain hidden through the
recorded 1.44× close-up and appear only beyond the 1.45× label threshold;
compact troop dots prevent fit-level clutter while semantic hit targets remain
48px.

## Empirical and security limits

`tournament-summary.json` is a seeded software-policy profile. Identical setup
seeds are repeated over every opening seat and five cyclic policy assignments;
two-seat policy comparisons repeat both seat assignments and both openers.
Games that reach the fixed action ceiling stay censored. Repeats sharing a seed
are correlated, so Wilson intervals are descriptive—not independent trials,
Elo, a human-play study, a mathematical balance proof, or proof that the five
policies are monotonic.

The recorded profile ran 215 games at a 1,000-action ceiling: 59 completed and
156 remained censored while still changing ownership; zero policy runs stopped
without an action and all stayed within declared budgets. Mixed-seat completion
was 8/10, 7/15, 3/20, 4/25, 2/30, 3/35, and 0/40 from two through eight seats.
Those figures diagnose pacing under this cap; they do not justify map or bonus
tuning. Each seat-count case has only one independently selected setup seed.

`owasp-2025-review.md` is a scoped source/test disposition. It is not a
penetration test or blanket clearance. Inherited dependency advisories,
publisher signing, installed Android, physical devices, real household LAN,
credential custody, monitoring, deployment, and release approval remain open.
