# Ringlands Continents evidence

`before/` was exported and captured from untouched commit `242ff137` on
`feature/capture-the-globe` before any source edit. It uses the repository's
original `qa/capture-globe-screenshot-runner.cjs` and records the previous
Atlas Front, Far Archipelagos and legacy Ringlands presentation.

`after/` is the current exported web app served by a real exact-loopback
`http://127.0.0.1:8127` listener. At both 320×640 and 1024×768 it contains:

- fitted full and actual-component captures for unchanged Atlas Front and Far
  Archipelagos, plus new Ringlands Continents;
- a selected continental full/component pair;
- a 1.44× continental full/component pair; and
- card-art and library captures retained as honest runner output.

`after/capture-globe-results.json` records 48 rendered territory controls,
48px minimum controls, selection, two-contact touch pinch, one-contact touch
pan, mouse wheel, Fit/reset, 2–8-seat setup, card art and zero captured browser,
page or HTTP errors for both viewports. The touch sequence runs specifically on
`ringlands-v2` and verifies that pinch/pan preserve the existing selection
without accepting another tap before Fit and Reset are checked.

One intermediate refresh timed out inside Chromium's full-page screenshot call
after interaction assertions; it produced no success manifest and is not used
as evidence. The final runner allows 180 seconds for software rendering and
then completed both viewports with the zero-error manifest checked in here.

`generator-audit.json` is the concise stable/result audit from the pinned
Shapely 2.1.2 generator. The generated TypeScript contains the complete
per-territory audit and shared-border lengths.

`tournament-summary.json` records the new four-map full pairing profile: 860
games with a fixed 1,000-action cap. It keeps capped games censored, includes
Wilson and censor-sensitivity bounds, and states that repeated openers and
level assignments share one seed per map/case and are therefore correlated.

`owasp-2025-review.md` is the scoped source/test disposition. It records the
unchanged lockfile and the still-open fresh dependency audit rather than
claiming a clean security gate.

These are deterministic authoring and software Chromium/export proofs. They
are not physical-device, installed-Android, GPU-driver, household-LAN, human
balance, release-signing or production-security claims.
