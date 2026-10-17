# Meridian Reach v1 evidence

This directory contains compact, reproducible evidence for the new
`meridian-reach-v1` map. The visual before/after gallery is kept in
`docs/assets/capture-globe/meridian-reach-v1/` so it renders directly in the
design record.

- `generator-audit.json` is the stable result from the pinned Shapely 2.1.2
  generator. It records the complete region, degree, area, shared-border,
  topology, coverage, marker-clearance, and content-hash audit.
- `browser-results.json` is the manifest from the actual exported web app at
  320×640 and 1024×768. Both runs rendered 48 territory controls and passed
  selection, two-contact touch pinch, one-contact touch pan, wheel zoom,
  Fit/reset, 2/8-seat setup, card art, and zero captured browser/page/HTTP
  errors. The tested new-match choices were Atlas Front, Far Archipelagos, and
  Meridian Reach.
- `tournament-summary.json` records 215 Meridian-only paired seeded software
  games at a fixed 1,000-action cap. It preserves all 137 capped games as
  censored and identifies every one as still changing at the cap; no game is
  relabeled a draw and no policy stopped producing actions.
- `owasp-2025-review.md` gives the scoped security disposition and preserves
  the non-zero dependency-audit result as an open gate.

The corresponding full tournament trace is intentionally retained outside the
repository at `/tmp/capture-globe-meridian-tournament.json` (about 3.1 MiB);
the checked-in summary has the declared pairing design, intervals, timing,
censor sensitivity, budgets, and aggregate outcomes needed to review it.

These artifacts are deterministic authoring and software-rendered evidence.
They are not physical-device, installed-Android, household-LAN, human balance,
release-signing, or production-security clearance.

## Longer matched-seed comparison

The subsequent 12,000-action, three-seed full profile pairs Atlas and Meridian
on the same numeric seeds, openers and level rotations: 1,290 games, with
613/645 Atlas and 624/645 Meridian games completed. All 53 capped games remain
censored; one Meridian game has a long no-ownership-change window.
The detailed completion distributions, region occupancy, setup/opener limits,
and raw evidence are in [the comparative report](../../../docs/capture-globe-meridian-balance.md).
