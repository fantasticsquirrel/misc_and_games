# Capture Globe geography visual evidence

`before/` is the untouched pre-edit export and smoke run. `after/` is the
current exported app over a real `http://127.0.0.1:8127` listener.

Key comparisons:

- `before/capture-globe/after-component-{phone,tablet}.png`: former fake Atlas
  continent clusters.
- `after/capture-globe/after-globe-component-{phone,tablet}.png`: Natural Earth
  Equal Earth Atlas partition.
- `after/capture-globe/after-{archipelago,ringlands}-component-{phone,tablet}.png`:
  current spacing-aware organic fictional maps.
- Matching `*-full-*` files retain the complete gameplay layout.
- `before/capture-globe-baseline-results.json` and
  `after/capture-globe-results.json` are the QA manifests.

The after manifest covers touch selection, pinch, pan, wheel, fit/reset,
48 territories, 48dp controls, 2–8 seats, all three map captures, card art, and
zero captured browser errors. Images are software Chromium evidence, not a
physical-device claim.
