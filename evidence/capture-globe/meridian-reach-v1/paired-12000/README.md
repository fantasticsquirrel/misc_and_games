# Matched-seed 12,000-action verification

Source: `34c91f5`; rules, map geometry, bonuses and AI unchanged. Full profile,
three setup seeds per case, both maps, all 2–8 seats, every opener and five
cyclic level placements; strength series includes both assignments/openers.
Both original map-dependent numeric seed offsets are zeroed in this isolated
runner, so all 645 map-independent fixture tuples match exactly. Map-specific
territory ordering/layouts are retained, not magically identical initial boards.

```sh
npm run build --workspace=@little-game-hub/game-capture-globe
node qa/capture-globe-paired-comparison.mjs > /tmp/paired.json
node qa/summarize-capture-globe-paired.mjs /tmp/paired.json > /tmp/summary.json
```

`raw-games.json.gz` preserves all 1,290 games, AI-run timings, sampled progress,
terminal boards, censor reasons and region observations. `raw-sha256.txt` hashes
the uncompressed JSON. The original local trace is
`/tmp/capture-globe-meridian-paired-12000.json`; exact executed transformed source
is `/tmp/capture-globe-meridian-paired-executed.mjs`. The committed runner applies
the same two seed replacements with defensive occurrence checks and metadata.
`summary.json` preserves the original summary plus derived pairing, seat,
seed-cluster and region occupancy distributions. `map-metrics.json` records both
runtime graph distributions. Full interpretation: [balance report](../../../../docs/capture-globe-meridian-balance.md).

Three seed clusters per case are not 645 independent replicates. Descriptive
Wilson intervals are not cluster-corrected inference. Occupancy samples are
post-AI-run observations, not actual turns or uninterrupted hold durations.
Capped games remain censored; no artificial draw or winner is assigned.

Security review (OWASP Top 10:2025): evidence-only local runners read fixed
repository source and JSON; the data-URL import executes that trusted local
harness, never network/user text. No production auth, endpoints, dependencies,
credentials, server or UI changed. Runtime source replacement is isolated from
the shipped application and guarded against harness format drift. Raw logs hold
synthetic seat IDs, public boards and synthetic hand counts, not credentials.
Existing dependency/device/release gates remain open. Both scripts pass syntax,
synthetic summary assertions and a 34-game smoke pipeline (17 matched tuples).
Research recomputation/tests pass 9/9; Meridian authoring tests pass 9/9.
