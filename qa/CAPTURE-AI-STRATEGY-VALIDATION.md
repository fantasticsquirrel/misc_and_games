# Capture AI: strategic restraint and private personalities

Source-only work, 2026-10-26. The requested improvement is deliberate attack stopping, less overextension, and consistent hidden behavioral variety—not a claim of universally stronger AI or monotonic difficulty ratings. No app/server build, export, APK, push, merge, release, or hosted artifact was produced for this change.

## Policy behavior and thresholds

The shared `packages/game-capture-globe/src/ai.ts` policy runs in offline play and authoritative LAN computer turns. Every difficulty now uses a common risk/benefit gate instead of merely continuing while an attack is legal:

- Estimate conquest probability and expected troop losses after reserving defenders at the source. The standard maximum-dice combat estimator is exact up to 64 attacking and 64 defending troops. Larger armies use ratio normalization and bilinear interpolation into the same 65×65 table, scaling survivors back up. That is a bounded, conservative approximation, **not exact large-army odds**.
- Estimate visible counterattack pressure as the strongest adjacent non-neutral army plus 20% of the next. Each army contributes its troops minus the required stay-behind troop plus half a bounded public-income-per-frontier estimate. Neutral buffers cannot attack and are excluded.
- Reserve `1 + ceil(pressure × personality.reserve)` troops. Check both the existing border and the prospective destination. Expected destination shortage may not exceed the profile allowance, plus one troop for a region completion or elimination. A match-winning elimination can waive that destination-shortage check, but not the conquest-confidence gate.
- Value the first capture/card of a turn, next territory-count reinforcement, region completion/denial, and elimination. Card values use public hand **counts**, never opposing card identities. The first-card reward disappears after a capture, making consolidation a real option.
- Price casualties as `expectedLoss × 1.15 / (1 + max(0, available - destinationReserve) / 12)`: small armies are loss-sensitive, while a large surplus can fund a useful breakthrough. Minimum accepted benefit is 0.2 before a capture and 0.8 afterward. These are authored heuristic weights, not calibrated utilities.
- Deploy between defensive shortfalls and useful offensive concentration; occupation preserves both fronts rather than always moving the maximum; fortification leaves a source reserve and moves connected interior/surplus troops toward a useful border.

Internal profile parameters (never shown in game UI or LAN projections):

| Profile | Reserve multiplier | Minimum estimated win chance | Normal destination-shortage allowance | Main preference |
|---|---:|---:|---:|---|
| Guardian | 0.60 | 0.78 | 0 | Defense weight 1.35 |
| Expansionist | 0.36 | 0.66 | 1 | Lower reserve; defense weight 0.85 |
| Opportunist | 0.45 | 0.73 | 0.5 | First-card weight 1.45; elimination weight 1.30 |
| Planner | 0.49 | 0.72 | 0.5 | Region weight 1.40 |

Difficulty still determines selection: novice picks among safe options with an additional deterministic chance to stop; level 2 favors conquest confidence; level 3 favors tactical benefit; level 4 favors regional strategy; level 5 compares HOLD against up to three safe attacks using two independently seeded rollout samples each. Rollouts reserve room for mandatory occupation, so a horizon-ending conquest is not charged casualties without receiving its territory. Tiny custom rollout budgets use the strategic fallback. A rollout stops after its intended conquest or voluntary retreat; if its action budget expires mid-battle, Expert retains the safe strategic choice instead of mistaking early casualties for a completed losing attack.

Per-decision candidate limits remain 48/64/96/128/256; per-turn chunk limits remain 20/28/36/48/64. Level 5 allows at most 40 simulated actions per decision; the others do not roll out. A cheap graph shortlist precedes full attack/fortification scoring. The reported count is shortlisted action evaluations, not every nested neighbor lookup. Graph scans, the fixed combat table, and rollout work are bounded independently of imported troop counts. Defense remains a heuristic: unlucky dice or coordinated opponents can still create exposed borders.

## Assignment, privacy, and compatibility

- `personality.ts` assigns each seat a stable profile at match creation with a domain-separated hash of the setup seed, map, seat list, and actor identity. The engine does not know which seats are computers, so human-seat assignments are dormant. Profiles may repeat in a match; different seeds provide variety. Assignment never consumes battle/card RNG and never uses `Math.random`.
- Optional canonical `aiPersonalities` is persisted in schema-1 state. Old schema-1 saves lacking it receive deterministic defaults from immutable map/seat identity; validation hydrates the full map on load. Present invalid/partial records are rejected rather than silently rerolled. New-game and legacy fallback assignment are deliberately distinct.
- Updated-version save/restore and host reconnect retain the same profiles. No wire/rules/schema version is changed. Downgrading to a pre-feature implementation is outside this stability guarantee: an older decoder can discard unknown private fields.
- Actor and spectator projections remain explicit allowlists; neither profiles nor their seed are added to public snapshots or events. Offline save/host canonical storage is private application state, not encryption against someone inspecting local files.
- Policy input strips opponent card identities, the real deck/discard, real battle RNG, and other players' profiles. Public card counts travel separately for reward estimates. Hypothetical rollouts use an independent, state-derived seed and do not consume or predict real dice.

## Source regression checks

- `npm run typecheck`: all workspaces passed without emission; the Capture package was rechecked after the final internal rollout fix.
- `npm test --workspace mobile -- --runInBand`: **112 suites / 1,900 tests passed** on final source, including Capture rules, privacy, persistence, strategic behavior, computer scheduling, and the existing 2048/UI regressions.
- `node --test qa/capture-ai-benchmark.test.cjs`: **4 tests passed**.
- `git diff --check`: passed.

New tactical checks cover source/destination exposure at every profile and difficulty; reserve-aware occupation; neutral buffers; post-card region completion and elimination; private-information invariance; four distinct profile signatures; replay/save stability and finite turn handoff; a 1,000-vs-50 breakthrough; and custom Expert rollout budgets from 0 through 40. Independent dice enumeration and exact/approximation-boundary monotonicity are tested separately. The first full run caught the large-army horizon issue; the corrected source then passed the entire suite. PostgreSQL/native-device/end-to-end build tests were not run under the build hold.

## Reproducible source-only comparison

`qa/capture-ai-benchmark.cjs` transpiles source TypeScript **in memory**; it does not read or emit a package `dist`, app bundle, or server build. The archived baseline fixture is the AI from commit `4a9bbfaacb7c808fc2b11d2c90800be6c8838298`, with only relative imports relocated. Both policies use the same current rules engine and identical seeded starting boards. The fixture SHA-256 is checked in the harness unit tests.

```sh
node --test qa/capture-ai-benchmark.test.cjs
CAPTURE_AI_SEEDS=2 node qa/capture-ai-benchmark.cjs > /tmp/capture-ai-benchmark-final.json
CAPTURE_AI_MULTIPLAYER=1 node qa/capture-ai-benchmark.cjs > /tmp/capture-ai-multiplayer-final.json
```

The paired run covers Earth, Archipelago, Meridian Reach, and Shattered Reaches; all five difficulties; two setup seeds per map/level; both opening seats; and both policy-to-seat assignments: **160 two-seat games** with neutral buffers. A game is capped at 4,000 actions or 500 turns. Caps are censored outcomes, never relabeled draws. The four repeats of a seed are correlated paired observations, not independent replications. Battle draw positions diverge after policies choose different actions.

For each game, the first attack decision and subsequent stop decisions are sampled up to twelve times. Both policies choose from exactly the same sampled state; updated choices must survive JSON roundtrip unchanged. Separate mixed-level 3/5/8-seat probes run three rounds on each map, bounded to 800 actions per case; these are progression/persistence checks, not multiplayer win-rate measurements.

### Final sampled results

Final run on Node v24.22.1: **142 completed games, 18 censored at the turn cap; updated 89 wins, baseline 53**. Zero rejected actions, zero zero-action stalls, and all reported candidate/rollout budgets respected. The caps are observation bounds, not a claim that every match finishes within 500 turns.

| Difficulty | Updated wins | Baseline wins | Censored | Updated decision p95 (host only) |
|---|---:|---:|---:|---:|
| 1 | 32 | 0 | 0 | 1.64 ms |
| 2 | 16 | 16 | 0 | 0.85 ms |
| 3 | 17 | 6 | 9 | 0.32 ms |
| 4 | 15 | 8 | 9 | 0.28 ms |
| 5 | 9 | 23 | 0 | 2.61 ms |

At a policy's turn end, an active border is exposed when its largest adjacent non-neutral stack, minus its required stay-behind troop, exceeds the defending stack. The threat-deficit sum counts that excess; it is not an exact probability of counterattack or pooled-opponent strength.

| Observation | Baseline | Updated |
|---|---:|---:|
| Exposed / active borders, completed games only | 44.22% | 11.96% |
| Attacks / turn, completed games only | 7.97 | 4.72 |
| Threat-deficit sum / turn, completed games only | 48.34 | 4.13 |
| Exposed / active borders, including censored games | 48.42% | 9.88% |
| Total attacks, including censored games | 25,627 | 14,392 |

These aggregate board metrics compare different trajectories, so the same-state samples matter too: 439 of 1,920 sampled positions changed from a baseline attack to an updated stop; none changed in the opposite direction. Of the 384 level-5 samples, 16 selected HOLD where the updated level-4 policy would still attack. Across whole games, level 5 stopped after a rollout comparison 34 times; other stops came from the common safety/benefit gate.

All twelve 3/5/8-seat probes reached the requested three rounds, every seat progressed, and 192 turn checkpoints restored identically across 1,076 actions. No probe stalled or exceeded the action/rollout budgets. The harness's four unit tests also passed, including archived-fixture integrity, neutral-excluding exposure, repeated deterministic paired outcomes, and multiplayer checkpoint progression.

Source SHA-256 values recorded before the final run:

| Source | SHA-256 |
|---|---|
| Archived baseline AI | `a0906e2d7d2fd8f1dd1aa71eef7dc8cf1b39ff0c7b5fef96bb1bd3ac8cfcdab5` |
| `src/ai.ts` | `0e8ff0aa868ee4b7d66343c4a15835aa0916efa3743a94489b5669655cc8940c` |
| `src/ai-combat.ts` | `bd55298233f38085bd9e2e4b2e5e407634736d3a04ce041391028db92458268f` |
| `src/engine.ts` | `f7687d6070207917503806229eb0201ca721c091eceaf50cd7bb1da9161f8d86` |
| `src/personality.ts` | `6cefa41ff10a7cc0cc696fa650b801f7a8a051c35fb82afaf5ac17060ac8ee7e` |

The full temporary simulation JSON is reproducible with the commands above, not committed as a generated artifact. Raw timings are host/process observations, not device performance guarantees.

### Limits and negative evidence

The final two-seed run favored the updated policy overall but showed a **level-5 regression against the old level-5 opponent: 9–23**. A separate pre-final diagnostic forced the updated side to level 4 while keeping the old side at level 5, using the same level-5 seeds/openers/assignments. It scored 9–23, equal to the final updated level-5 score; disabling rollouts was therefore not a demonstrated remedy. This diagnostic preceded the final large-army estimator/candidate-accounting/horizon changes and is not substituted for the final benchmark. The stricter common defense/expansion trade-off, not merely HOLD rollouts, can sacrifice early economy against the old aggressive expert. This is reported, not hidden by an aggregate win count.

Censored games can include a small, heavily defended updated holdout against a much richer baseline opponent. In the final Earth level-3 game with seed 81623, opener 1, and updated seat 0, the updated player held one territory/723 troops/income 3 and the old player held 41 territories/8,505 troops/income 35 at the 500-turn observation cap; their largest opposing boundary stacks were 723 and 721. There had been no capture for 1,919 actions. That is an unresolved long standoff, not a draw or a completed victory. Safety summaries therefore report completed-games-only metrics as well as the full population.

No result proves universal strength, perfect defense, mathematical balance, ordered difficulty ratings, physical-device timing, or native/LAN end-to-end deployment behavior. Shared-source tests and simulations do not replace the later paired app/server build and device gates, which remain on hold.
